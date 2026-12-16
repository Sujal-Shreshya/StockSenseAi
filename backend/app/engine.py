"""Background work: fill resting orders, settle expiries, run strategies, enforce risk limits."""
import asyncio
import copy
import logging
import time
from datetime import datetime, timedelta, timezone

from sqlalchemy import select

from .broker import BrokerError, PaperBroker
from .db import Session
from .market import market
from .models import Deployment, Equity, Event, Order, Position, User
from .strategies import REGISTRY

log = logging.getLogger("smartalgo")
_tasks: dict[int, asyncio.Task] = {}
_run_locks: dict[int, asyncio.Lock] = {}


def ist_day() -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=5, minutes=30)).date().isoformat()


def run_lock(dep_id: int) -> asyncio.Lock:
    return _run_locks.setdefault(dep_id, asyncio.Lock())


async def tick_once(dep_id: int) -> bool:
    """Run one strategy step. Returns False when the deployment is no longer running."""
    async with run_lock(dep_id), Session() as db:
        dep = await db.get(Deployment, dep_id)
        if not dep or dep.status != "running":
            return False
        user = await db.get(User, dep.user_id)
        if user.halted or user.status != "active":
            return True
        strategy = REGISTRY[dep.strategy](db, dep, PaperBroker(db, dep.user_id, f"dep:{dep.id}"))
        strategy.state = copy.deepcopy(dep.state or {})
        try:
            await strategy.on_tick()
        finally:
            dep.state = copy.deepcopy(strategy.state)
            await db.commit()
        return True


async def _run(dep_id: int) -> None:
    failures = 0
    while True:
        try:
            if not await tick_once(dep_id):
                return
            failures, wait = 0, 5
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # keep running: retry with a growing wait
            failures += 1
            wait = min(5 * 2 ** failures, 60)
            log.warning("deployment %s: %s", dep_id, exc)
            if failures == 1:
                async with Session() as db:
                    dep = await db.get(Deployment, dep_id)
                    if dep:
                        db.add(Event(user_id=dep.user_id, book=f"dep:{dep.id}", message=f"Retrying: {exc}"))
                        await db.commit()
        await asyncio.sleep(wait)


def launch(dep_id: int) -> None:
    from . import config

    if config.RUN_JOBS and (dep_id not in _tasks or _tasks[dep_id].done()):
        _tasks[dep_id] = asyncio.create_task(_run(dep_id))


async def square_off(db, user_id: int, book: str) -> list[str]:
    """Cancel open orders and close positions of one book. Tries every step."""
    errors = []
    broker = PaperBroker(db, user_id, book)
    orders = (await db.scalars(select(Order).where(
        Order.user_id == user_id, Order.book == book, Order.status == "open"))).all()
    for order in orders:
        try:
            await broker.cancel_order(order.id)
        except BrokerError as exc:
            errors.append(str(exc))
    for p in sorted(await broker.positions(), key=lambda p: p["size"]):
        try:
            from .broker import OrderRequest

            await broker.place_order(OrderRequest(symbol=p["symbol"], size=abs(p["size"]),
                                                  side="buy" if p["size"] < 0 else "sell", reduce_only=True))
        except Exception as exc:
            errors.append(f"{p['symbol']}: {exc}")
    return errors


async def halt(db, user: User, reason: str) -> list[str]:
    """Kill switch: stop strategies, square everything off, block new risk."""
    user.halted = reason
    db.add(Event(user_id=user.id, message="Trading halted" if reason == "kill" else "Daily loss limit hit"))
    await db.commit()
    deployments = (await db.scalars(select(Deployment).where(
        Deployment.user_id == user.id, Deployment.status != "stopped"))).all()
    books = {"manual"} | {f"dep:{d.id}" for d in deployments}
    for dep in deployments:
        dep.status = "stopped"
    await db.commit()
    errors = []
    for book in books:
        async with run_lock(int(book[4:]) if book.startswith("dep:") else 0):
            errors += await square_off(db, user.id, book)
    return errors


async def check_risk(db, user: User) -> None:
    equity = (await PaperBroker(db, user.id).balance())["equity"]
    today = ist_day()
    if user.day != today:
        user.day, user.day_start_equity = today, equity
        if user.halted.startswith("daily:"):
            user.halted = ""
        await db.commit()
    elif user.daily_loss_limit and not user.halted and user.day_start_equity - equity >= user.daily_loss_limit:
        await halt(db, user, f"daily:{today}")


async def engine_step(record_equity: bool = False) -> None:
    async with Session() as db:
        for order_id, user_id, book in (await db.execute(
                select(Order.id, Order.user_id, Order.book).where(Order.status == "open"))).all():
            try:
                await PaperBroker(db, user_id, book).check_resting(order_id)
            except Exception as exc:
                log.warning("order %s: %s", order_id, exc)
                await db.rollback()
        for pos_id, user_id, symbol in (await db.execute(
                select(Position.id, Position.user_id, Position.symbol))).all():
            try:
                product = await market.product(symbol)
                if product["expiry"] and datetime.fromisoformat(
                        product["expiry"].replace("Z", "+00:00")).timestamp() <= time.time():
                    await PaperBroker(db, user_id).settle(pos_id, await market.settlement_price(product))
            except Exception as exc:
                log.warning("position %s: %s", symbol, exc)
                await db.rollback()
        for user_id in (await db.scalars(select(User.id).where(User.status == "active"))).all():
            try:
                user = await db.get(User, user_id, populate_existing=True)
                await check_risk(db, user)
                if record_equity:
                    value = (await PaperBroker(db, user_id).balance())["equity"]
                    db.add(Equity(user_id=user_id, value=value))
                    await db.commit()
            except Exception as exc:
                log.warning("user %s: %s", user_id, exc)
                await db.rollback()


async def engine_loop() -> None:
    last = 0.0
    while True:
        record = time.time() - last >= 300
        try:
            await engine_step(record)
            if record:
                last = time.time()
        except Exception as exc:
            log.warning("engine: %s", exc)
        await asyncio.sleep(2)


async def start() -> asyncio.Task:
    async with Session() as db:
        for dep_id in (await db.scalars(select(Deployment.id).where(Deployment.status == "running"))).all():
            launch(dep_id)
    return asyncio.create_task(engine_loop())


async def stop(main: asyncio.Task) -> None:
    for task in [main, *_tasks.values()]:
        task.cancel()
    await asyncio.gather(main, *_tasks.values(), return_exceptions=True)
