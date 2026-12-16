import asyncio

from app import accounting, engine
from app.market import market

FUT = {"type": "perpetual_futures", "contract_value": 0.001, "taker_fee": 0.0005}
CALL = {**FUT, "type": "call_options"}


def order(client, **body):
    return client.post("/api/trading/orders", json={"symbol": "BTCUSD", "side": "buy", "size": 10, **body})


def account(client):
    return client.get("/api/trading/account").json()


def test_position_maths():
    assert accounting.apply_fill(0, 0, 10, 100, 1) == (10, 100, 0)
    assert accounting.apply_fill(10, 100, 10, 200, 1) == (20, 150, 0)
    assert accounting.apply_fill(10, 100, -4, 110, 1) == (6, 100, 40)
    assert accounting.apply_fill(10, 100, -15, 110, 1) == (-5, 110, 100)
    assert accounting.apply_fill(-10, 100, 10, 90, 1) == (0, 0.0, 100)


def test_fees_and_margin():
    assert accounting.fee(FUT, 90000, 10, 90000) == 0.45
    assert accounting.fee(CALL, 10, 10, 90000) == 0.01  # capped at 10% of premium
    assert accounting.margin(FUT, 10, 90000, 90000, 10) == 90
    assert accounting.margin(CALL, -10, 100, 90000, 10) == 91


def test_approval_and_admin_only(client):
    admin = {"email": "a@x.com", "password": "password123"}
    user = {"email": "b@x.com", "password": "password123"}
    client.post("/api/auth/register", json=admin)
    client.post("/api/auth/register", json=user)
    assert client.post("/api/auth/login", json=user).status_code == 403
    client.post("/api/auth/login", json=admin)
    assert client.post("/api/admin/users/2", json={"action": "approve"}).status_code == 200
    assert client.post("/api/auth/login", json=user).status_code == 200
    assert client.get("/api/admin/users").status_code == 403


def test_market_order_fills_at_ask_and_charges_fee(admin):
    ask = admin.get("/api/market/ticker/BTCUSD").json()["ask"]
    assert order(admin).json()["fill_price"] == ask
    data = account(admin)
    assert data["positions"][0]["size"] == 10
    assert data["fills"][0]["fee"] > 0
    assert data["wallet"]["balance"] < 10_000


def test_limit_rests_then_fills(admin):
    mark = admin.get("/api/market/ticker/BTCUSD").json()["mark"]
    assert order(admin, type="limit", price=mark * 0.5).json()["status"] == "open"
    assert order(admin, type="limit", price=mark * 2).json()["status"] == "filled"


def test_bracket_one_cancels_other(admin):
    mark = admin.get("/api/market/ticker/BTCUSD").json()["mark"]
    order(admin, stop_loss=mark * 0.5, take_profit=mark * 1.5)
    assert len(account(admin)["open_orders"]) == 2
    admin.post("/api/trading/close", json={"book": "manual", "symbol": "BTCUSD"})
    assert account(admin)["open_orders"] == [] and account(admin)["positions"] == []


def test_rejects(admin):
    assert "Not enough balance" in order(admin, size=1_000_000).json()["detail"]
    assert order(admin, reduce_only=True).status_code == 400
    assert order(admin, symbol="NOPE").status_code == 502


def test_kill_switch(admin):
    order(admin)
    assert admin.post("/api/risk/kill").json()["ok"]
    assert account(admin)["positions"] == []
    assert order(admin).status_code == 400
    admin.post("/api/risk/resume")
    assert order(admin).status_code == 200


def test_daily_loss_limit_halts(admin):
    asyncio.run(engine.engine_step())  # records the day's starting equity
    admin.put("/api/risk/limits", json={"daily_loss_limit": 0.01})
    order(admin)  # spread and fee already lose more than the limit
    asyncio.run(engine.engine_step())
    data = account(admin)
    assert data["wallet"]["halted"] and data["positions"] == []


def test_every_strategy_runs_on_its_own_book(admin):
    ids = [admin.post("/api/deployments", json={"strategy": s["key"]}).json()["id"]
           for s in admin.get("/api/strategies").json()]
    for dep_id in ids:
        asyncio.run(engine.tick_once(dep_id))
    books = {p["book"] for p in account(admin)["positions"]}
    assert len(books) == 2  # straddle and condor enter at once; trend strategies wait
    for dep_id in ids:
        assert admin.post(f"/api/deployments/{dep_id}/squareoff").json()["ok"]
    assert account(admin)["positions"] == []


def test_bad_settings_refused(admin):
    body = {"strategy": "ema_crossover", "params": {"size": -1}}
    assert admin.post("/api/deployments", json=body).status_code == 422


def test_option_chain(admin):
    data = admin.get("/api/market/chain/BTC").json()
    assert data["atm"] and data["rows"][0]["call"]["delta"] > 0 > data["rows"][0]["put"]["delta"]


def test_settlement(admin):
    row = admin.get("/api/market/chain/BTC").json()["rows"][0]
    symbol = row["call"]["symbol"]
    order(admin, symbol=symbol)
    import time
    market.clock = time.time  # the frozen expiry is in the future, so move the engine past it
    real, time.time = time.time, lambda: 1_900_000_000.0
    try:
        asyncio.run(engine.engine_step())
    finally:
        time.time = real
    assert account(admin)["positions"] == []
