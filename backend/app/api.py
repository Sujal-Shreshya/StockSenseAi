import re

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from . import config, engine
from .broker import OrderRequest, PaperBroker
from .db import get_db
from .market import RESOLUTIONS, market
from .models import Deployment, Equity, Event, Fill, Order, Position, User
from .security import (COOKIE, check_password, current_user, hash_password, make_token,
                       rate_limit, superadmin)
from .strategies import REGISTRY

router = APIRouter(prefix="/api")


def rows(items, *hide):
    return [{c.name: getattr(i, c.name) for c in i.__table__.columns if c.name not in hide} for i in items]


def public(user: User) -> dict:
    return {"id": user.id, "email": user.email, "role": user.role, "status": user.status,
            "halted": bool(user.halted), "daily_loss_limit": user.daily_loss_limit}


class Credentials(BaseModel):
    email: str = Field(max_length=200)
    password: str = Field(min_length=8, max_length=72)


def set_cookie(response: Response, request: Request, user: User) -> None:
    response.set_cookie(COOKIE, make_token(user), httponly=True, samesite="strict",
                        secure=request.url.scheme == "https", max_age=7 * 86400)


@router.get("/health")
async def health():
    return {"ok": True, "market": market.name}


# ---------- accounts ----------
@router.post("/auth/register")
async def register(body: Credentials, request: Request, db: AsyncSession = Depends(get_db)):
    rate_limit(f"register:{request.client.host}")
    email = body.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(422, "Enter a valid email address.")
    if await db.scalar(select(User).where(User.email == email)):
        raise HTTPException(409, "That email is already registered.")
    first = not await db.scalar(select(func.count(User.id)))
    db.add(User(email=email, password_hash=hash_password(body.password),
                role="superadmin" if first else "user", status="active" if first else "pending"))
    await db.commit()
    return {"message": "Admin account created. Log in." if first else "Registered. Wait for approval."}


@router.post("/auth/login")
async def login(body: Credentials, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    rate_limit(f"login:{request.client.host}")
    user = await db.scalar(select(User).where(User.email == body.email.strip().lower()))
    if not user or not check_password(body.password, user.password_hash):
        raise HTTPException(401, "Wrong email or password.")
    if user.status != "active":
        raise HTTPException(403, "Your account is waiting for approval." if user.status == "pending"
                            else "Your access has been revoked.")
    set_cookie(response, request, user)
    return public(user)


@router.post("/auth/logout")
async def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.get("/auth/me")
async def me(user: User = Depends(current_user)):
    return public(user)


class PasswordChange(BaseModel):
    current: str
    new: str = Field(min_length=8, max_length=72)


@router.post("/auth/password")
async def password(body: PasswordChange, request: Request, response: Response,
                   user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    rate_limit(f"password:{user.id}")
    if not check_password(body.current, user.password_hash):
        raise HTTPException(400, "Current password is wrong.")
    user.password_hash = hash_password(body.new)
    user.token_version += 1
    await db.commit()
    set_cookie(response, request, user)
    return {"ok": True}


@router.get("/admin/users")
async def users(_: User = Depends(superadmin), db: AsyncSession = Depends(get_db)):
    return [public(u) for u in await db.scalars(select(User).order_by(User.id))]


class AdminAction(BaseModel):
    action: str  # approve | revoke | delete | reset_password
    password: str | None = Field(None, min_length=8, max_length=72)


@router.post("/admin/users/{user_id}")
async def admin_action(user_id: int, body: AdminAction, admin: User = Depends(superadmin),
                       db: AsyncSession = Depends(get_db)):
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "User not found.")
    if target.id == admin.id:
        raise HTTPException(400, "You cannot change your own account here.")
    if body.action == "approve":
        target.status = "active"
    elif body.action == "revoke":
        target.status, target.token_version = "revoked", target.token_version + 1
        await engine.halt(db, target, "kill")
    elif body.action == "reset_password" and body.password:
        target.password_hash, target.token_version = hash_password(body.password), target.token_version + 1
    elif body.action == "delete":
        for model in (Order, Fill, Position, Deployment, Event, Equity):
            await db.execute(delete(model).where(model.user_id == target.id))
        await db.delete(target)
    else:
        raise HTTPException(422, "Unknown action.")
    await db.commit()
    return {"ok": True}


# ---------- market ----------
@router.get("/market/search")
async def search(q: str = "", _: User = Depends(current_user)):
    return await market.search(q)


@router.get("/market/ticker/{symbol}")
async def ticker(symbol: str, _: User = Depends(current_user)):
    return await market.ticker(symbol)


@router.get("/market/candles/{symbol}")
async def candles(symbol: str, resolution: str = "15m", _: User = Depends(current_user)):
    if resolution not in RESOLUTIONS:
        raise HTTPException(422, "Unknown timeframe.")
    return await market.candles(symbol, resolution)


@router.get("/market/chain/{underlying}")
async def chain(underlying: str, expiry: str | None = None, _: User = Depends(current_user)):
    options = [p for p in await market.products()
               if p["underlying"] == underlying and p["type"].endswith("options")]
    expiries = sorted({p["expiry"] for p in options})
    if not expiries:
        return {"expiries": [], "spot": 0, "rows": []}
    expiry = expiry if expiry in expiries else expiries[0]
    spot = (await market.ticker(f"{underlying}USD"))["spot"]
    table: dict[float, dict] = {}
    selected = [p for p in options if p["expiry"] == expiry]
    selected = sorted(selected, key=lambda p: abs(p["strike"] - spot))[:30]  # 15 strikes around ATM
    for p in selected:
        side = "call" if p["type"] == "call_options" else "put"
        table.setdefault(p["strike"], {"strike": p["strike"]})[side] = await market.ticker(p["symbol"])
    result = [table[k] for k in sorted(table)]
    atm = min(table, key=lambda k: abs(k - spot)) if table else 0
    return {"expiries": expiries, "expiry": expiry, "spot": spot, "atm": atm, "rows": result}


# ---------- trading ----------
class OrderBody(BaseModel):
    symbol: str
    side: str
    size: int = Field(gt=0, le=1_000_000)
    type: str = "market"
    price: float | None = None
    reduce_only: bool = False
    leverage: int = 10
    stop_loss: float | None = None
    take_profit: float | None = None


@router.post("/trading/orders")
async def place(body: OrderBody, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    order = await PaperBroker(db, user.id).place_order(OrderRequest(**body.model_dump()))
    return {"status": order.status, "fill_price": order.fill_price}


@router.delete("/trading/orders/{order_id}")
async def cancel(order_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await PaperBroker(db, user.id).cancel_order(order_id)
    return {"ok": True}


@router.get("/trading/account")
async def account(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    broker = PaperBroker(db, user.id)

    async def latest(model, *where, limit=50):
        query = select(model).where(model.user_id == user.id, *where).order_by(model.id.desc()).limit(limit)
        return rows(await db.scalars(query), "user_id")

    return {"wallet": await broker.balance(), "positions": await broker.positions(all_books=True),
            "open_orders": await latest(Order, Order.status == "open", limit=200),
            "history": await latest(Order, Order.status != "open"), "fills": await latest(Fill)}


class CloseBody(BaseModel):
    book: str
    symbol: str


@router.post("/trading/close")
async def close(body: CloseBody, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    broker = PaperBroker(db, user.id, body.book)
    pos = next((p for p in await broker.positions() if p["symbol"] == body.symbol), None)
    if not pos:
        raise HTTPException(404, "No such position.")
    await broker.place_order(OrderRequest(symbol=body.symbol, size=abs(pos["size"]),
                                          side="buy" if pos["size"] < 0 else "sell", reduce_only=True))
    return {"ok": True}


# ---------- portfolio ----------
def summarise(fills: list[Fill], unrealised: float) -> dict:
    realised, fees = sum(f.realised for f in fills), sum(f.fee for f in fills)
    closes = [f.realised for f in fills if f.realised]
    total, curve = 0.0, []
    for f in fills:
        total += f.realised - f.fee
        curve.append({"time": f.created_at.isoformat() + "Z", "value": total})
    return {"realised": realised, "unrealised": unrealised, "fees": fees,
            "net": realised + unrealised - fees, "trades": len(fills),
            "win_rate": 100 * sum(r > 0 for r in closes) / len(closes) if closes else None, "curve": curve}


@router.get("/portfolio")
async def portfolio(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    fills = (await db.scalars(select(Fill).where(Fill.user_id == user.id).order_by(Fill.id))).all()
    positions = await PaperBroker(db, user.id).positions(all_books=True)
    names = {f"dep:{d.id}": f"{REGISTRY[d.strategy].name} #{d.id}" for d in await db.scalars(
        select(Deployment).where(Deployment.user_id == user.id))}
    books = []
    for book in sorted({f.book for f in fills} | {p["book"] for p in positions}):
        open_ = [p for p in positions if p["book"] == book]
        books.append({"book": book, "name": names.get(book, "Manual"), "positions": open_,
                      **summarise([f for f in fills if f.book == book], sum(p["unrealised"] for p in open_))})
    equity = (await db.scalars(select(Equity).where(Equity.user_id == user.id)
                               .order_by(Equity.id.desc()).limit(500))).all()
    return {"total": summarise(fills, sum(p["unrealised"] for p in positions)), "books": books,
            "equity": [{"time": e.created_at.isoformat() + "Z", "value": e.value} for e in reversed(equity)]}


# ---------- strategies ----------
@router.get("/strategies")
async def catalog(_: User = Depends(current_user)):
    return [{"key": s.key, "name": s.name, "description": s.description,
             "schema": s.Params.model_json_schema()} for s in REGISTRY.values()]


class DeployBody(BaseModel):
    strategy: str
    params: dict = {}
    max_loss: float = Field(0, ge=0)


def validate(strategy: str, params: dict) -> dict:
    if strategy not in REGISTRY:
        raise HTTPException(404, "Unknown strategy.")
    try:
        return REGISTRY[strategy].Params(**params).model_dump()
    except ValidationError as exc:
        error = exc.errors()[0]
        raise HTTPException(422, f"{error['loc'][0]}: {error['msg']}")


async def own(db, user: User, dep_id: int) -> Deployment:
    dep = await db.get(Deployment, dep_id, populate_existing=True)
    if not dep or dep.user_id != user.id:
        raise HTTPException(404, "Strategy not found.")
    return dep


@router.post("/deployments")
async def deploy(body: DeployBody, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if user.halted:
        raise HTTPException(400, "Trading is halted. Resume trading first.")
    dep = Deployment(user_id=user.id, strategy=body.strategy, params=validate(body.strategy, body.params), state={})
    db.add(dep)
    await db.commit()
    engine.launch(dep.id)
    return {"id": dep.id}


@router.get("/deployments")
async def deployments(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    items = await db.scalars(select(Deployment).where(Deployment.user_id == user.id).order_by(Deployment.id.desc()))
    return [{**r, "name": REGISTRY[r["strategy"]].name} for r in rows(items, "user_id", "state")]


@router.get("/deployments/{dep_id}")
async def deployment(dep_id: int, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    dep = await own(db, user, dep_id)
    book = f"dep:{dep.id}"

    async def latest(model):
        query = select(model).where(model.user_id == user.id, model.book == book).order_by(model.id.desc()).limit(50)
        return rows(await db.scalars(query), "user_id")

    fills = (await db.scalars(select(Fill).where(Fill.user_id == user.id, Fill.book == book).order_by(Fill.id))).all()
    positions = await PaperBroker(db, user.id, book).positions()
    cls = REGISTRY[dep.strategy]
    return {**rows([dep], "user_id")[0], "name": cls.name, "schema": cls.Params.model_json_schema(),
            "positions": positions, "events": await latest(Event), "orders": await latest(Order),
            "summary": summarise(fills, sum(p["unrealised"] for p in positions))}


@router.put("/deployments/{dep_id}/params")
async def edit(dep_id: int, params: dict, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    async with engine.run_lock(dep_id):
        dep = await own(db, user, dep_id)
        dep.params = validate(dep.strategy, params)
        db.add(Event(user_id=user.id, book=f"dep:{dep.id}", message="Settings changed"))
        await db.commit()
    return {"ok": True}


@router.post("/deployments/{dep_id}/{action}")
async def control(dep_id: int, action: str, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    if action not in ("pause", "resume", "stop", "squareoff"):
        raise HTTPException(422, "Unknown action.")
    errors = []
    async with engine.run_lock(dep_id):
        dep = await own(db, user, dep_id)
        if action == "resume":
            if user.halted:
                raise HTTPException(400, "Trading is halted. Resume trading first.")
            if dep.status != "paused":
                raise HTTPException(400, "Only a paused strategy can be resumed.")
            dep.status = "running"
        elif action == "pause" and dep.status == "running":
            dep.status = "paused"
        elif action in ("stop", "squareoff"):
            dep.status = "stopped"
        db.add(Event(user_id=user.id, book=f"dep:{dep.id}", message=f"User: {action}"))
        await db.commit()
        if action == "squareoff":
            errors = await engine.square_off(db, user.id, f"dep:{dep.id}")
    if action == "resume":
        engine.launch(dep_id)
    return {"ok": not errors, "errors": errors}


# ---------- risk and wallet ----------
@router.post("/risk/kill")
async def kill(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    errors = await engine.halt(db, user, "kill")
    return {"ok": not errors, "errors": errors}


@router.post("/risk/resume")
async def resume(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    user.halted = ""
    user.day_start_equity = (await PaperBroker(db, user.id).balance())["equity"]
    await db.commit()
    return {"ok": True}


class Limits(BaseModel):
    daily_loss_limit: float = Field(ge=0)


@router.put("/risk/limits")
async def limits(body: Limits, user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    user.daily_loss_limit = body.daily_loss_limit
    await db.commit()
    return {"ok": True}


@router.post("/wallet/reset")
async def reset(user: User = Depends(current_user), db: AsyncSession = Depends(get_db)):
    await engine.halt(db, user, "kill")
    for model in (Order, Fill, Position, Equity):
        await db.execute(delete(model).where(model.user_id == user.id))
    user.balance = user.day_start_equity = config.START_BALANCE
    user.halted = ""
    await db.commit()
    return {"ok": True}
