from pydantic import BaseModel

from ..broker import OrderRequest, PaperBroker
from ..market import market
from ..models import Event

REGISTRY: dict[str, type["BaseStrategy"]] = {}


def register(cls):
    REGISTRY[cls.key] = cls
    return cls


class BaseStrategy:
    key: str
    name: str
    description: str
    Params: type[BaseModel]
    tick_seconds = 5

    def __init__(self, db, deployment, broker: PaperBroker):
        self.db, self.deployment, self.broker = db, deployment, broker
        self.params = self.Params(**deployment.params)
        self.state: dict = {}

    async def log(self, message: str) -> None:
        self.db.add(Event(user_id=self.deployment.user_id, book=self.broker.book, message=message))
        await self.db.commit()

    async def order(self, symbol: str, side: str, size: int, **extra):
        return await self.broker.place_order(OrderRequest(symbol=symbol, side=side, size=size, **extra))

    async def close_all(self) -> None:
        # Buy back shorts first, so the protection (long legs) is removed last.
        for p in sorted(await self.broker.positions(), key=lambda p: p["size"]):
            await self.order(p["symbol"], "buy" if p["size"] < 0 else "sell", abs(p["size"]), reduce_only=True)

    async def closed_candles(self, symbol: str, timeframe: str) -> list[dict]:
        return (await market.candles(symbol, timeframe, 250))[:-1]  # drop the forming candle

    async def on_tick(self) -> None:
        raise NotImplementedError
