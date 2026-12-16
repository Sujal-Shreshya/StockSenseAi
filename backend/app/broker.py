"""Broker interface and the paper (simulated) implementation."""
import asyncio
import uuid
from abc import ABC, abstractmethod
from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from . import accounting
from .market import MarketError, market
from .models import Event, Fill, Order, Position, User

_locks: dict[int, asyncio.Lock] = defaultdict(asyncio.Lock)


class BrokerError(Exception):
    pass


@dataclass
class OrderRequest:
    symbol: str
    side: str
    size: int
    type: str = "market"
    price: float | None = None
    reduce_only: bool = False
    leverage: int = 10
    stop_loss: float | None = None
    take_profit: float | None = None


class Broker(ABC):
    """Strategies and the API only use these methods, so a live broker can be added later."""

    @abstractmethod
    async def place_order(self, req: OrderRequest) -> Order: ...
    @abstractmethod
    async def cancel_order(self, order_id: int) -> None: ...
    @abstractmethod
    async def positions(self) -> list[dict]: ...
    @abstractmethod
    async def balance(self) -> dict: ...


class PaperBroker(Broker):
    def __init__(self, db: AsyncSession, user_id: int, book: str = "manual"):
        self.db, self.user_id, self.book = db, user_id, book

    async def _user(self) -> User:
        return await self.db.get(User, self.user_id, populate_existing=True)

    async def _position(self, symbol: str) -> Position | None:
        return await self.db.scalar(select(Position).where(
            Position.user_id == self.user_id, Position.book == self.book, Position.symbol == symbol)
            .execution_options(populate_existing=True))

    async def place_order(self, req: OrderRequest) -> Order:
        if req.side not in ("buy", "sell") or req.size <= 0:
            raise BrokerError("Side must be buy or sell and size must be above 0.")
        if req.type not in ("market", "limit", "stop_loss", "take_profit"):
            raise BrokerError("Unknown order type.")
        if req.type != "market" and not (req.price and req.price > 0):
            raise BrokerError("This order type needs a price.")
        if not 1 <= req.leverage <= 100:
            raise BrokerError("Leverage must be between 1 and 100.")
        await market.product(req.symbol)
        async with _locks[self.user_id]:
            user = await self._user()
            pos = await self._position(req.symbol)
            held = pos.size if pos else 0
            reducing = held != 0 and (held > 0) != (req.side == "buy")
            reduce_only = req.reduce_only or req.type in ("stop_loss", "take_profit")
            if user.halted and not (reduce_only and reducing):
                raise BrokerError("Trading is halted. Only reduce-only orders are accepted.")
            if reduce_only and not reducing:
                raise BrokerError("Reduce-only order: there is no position to reduce.")
            order = Order(user_id=self.user_id, book=self.book, symbol=req.symbol, side=req.side,
                          type=req.type, size=req.size, price=req.price, reduce_only=reduce_only,
                          leverage=req.leverage)
            self.db.add(order)
            await self.db.flush()
            await self._try_fill(order)
            if order.status == "rejected":
                await self.db.commit()
                raise BrokerError(order.note)
            if order.status == "filled" and (req.stop_loss or req.take_profit) and not reduce_only:
                await self._brackets(order, req)
            await self.db.commit()
            return order

    async def _brackets(self, parent: Order, req: OrderRequest) -> None:
        group = uuid.uuid4().hex[:8]
        side = "sell" if parent.side == "buy" else "buy"
        for kind, price in (("stop_loss", req.stop_loss), ("take_profit", req.take_profit)):
            if price:
                self.db.add(Order(user_id=self.user_id, book=self.book, symbol=parent.symbol, side=side,
                                  type=kind, size=parent.size, price=price, reduce_only=True,
                                  leverage=parent.leverage, group=group))

    async def _try_fill(self, order: Order) -> None:
        """Fill an open order if the current market allows it. Caller holds the lock."""
        tick = await market.ticker(order.symbol)
        buy = order.side == "buy"
        best = tick["ask"] if buy else tick["bid"]
        if order.type == "market" and not best:
            order.status, order.note = "rejected", "No price on that side of the order book."
            return
        if order.type == "limit":
            if not best or (best > order.price if buy else best < order.price):
                return
        if order.type in ("stop_loss", "take_profit"):
            # A stop-loss on a sell fires when price falls; a take-profit when it rises.
            falls = (order.type == "stop_loss") != buy
            if not (tick["mark"] <= order.price if falls else tick["mark"] >= order.price) or not best:
                return

        product = await market.product(order.symbol)
        pos = await self._position(order.symbol)
        held = pos.size if pos else 0
        size = order.size
        if order.reduce_only:
            if held == 0 or (held > 0) == buy:
                order.status, order.note = "cancelled", "No position left to reduce."
                return
            size = min(size, abs(held))

        signed = size if buy else -size
        charge = accounting.fee(product, best, size, tick["spot"])
        closing = min(abs(held), size) if held and (held > 0) != buy else 0
        opening = size - closing
        if opening:
            freed = accounting.margin(product, closing if held > 0 else -closing, pos.entry,
                                      tick["spot"], pos.leverage) if closing else 0
            needed = accounting.margin(product, opening if buy else -opening, best,
                                       tick["spot"], order.leverage) + charge
            if needed > (await self.balance())["available"] + freed:
                order.status, order.note = "rejected", f"Not enough balance: needs ${needed:,.2f}."
                return

        if not pos:
            pos = Position(user_id=self.user_id, book=self.book, symbol=order.symbol, size=0, entry=0)
            self.db.add(pos)
        pos.size, pos.entry, realised = accounting.apply_fill(
            pos.size, pos.entry, signed, best, product["contract_value"])
        if opening:
            pos.leverage = order.leverage
        user = await self._user()
        user.balance += realised - charge
        order.status, order.fill_price, order.size = "filled", best, size
        self.db.add(Fill(user_id=self.user_id, book=self.book, symbol=order.symbol, side=order.side,
                         size=size, price=best, fee=charge, realised=realised))
        self.db.add(Event(user_id=self.user_id, book=self.book,
                          message=f"Filled {order.side} {size} {order.symbol} at {best:,.2f}"))
        await self.db.flush()
        if order.group:
            await self._cancel_where(Order.group == order.group, Order.id != order.id)
        if pos.size == 0:
            await self._cancel_where(Order.symbol == order.symbol, Order.book == self.book,
                                     Order.reduce_only.is_(True), Order.id != order.id)
            await self.db.delete(pos)
            await self.db.flush()

    async def _cancel_where(self, *conditions) -> None:
        rows = await self.db.scalars(select(Order).where(
            Order.user_id == self.user_id, Order.status == "open", *conditions))
        for row in rows:
            row.status = "cancelled"

    async def check_resting(self, order_id: int) -> None:
        async with _locks[self.user_id]:
            order = await self.db.get(Order, order_id, populate_existing=True)
            if order and order.status == "open":
                await self._try_fill(order)
                await self.db.commit()

    async def cancel_order(self, order_id: int) -> None:
        async with _locks[self.user_id]:
            order = await self.db.get(Order, order_id, populate_existing=True)
            if not order or order.user_id != self.user_id or order.status != "open":
                raise BrokerError("That order is not open.")
            order.status = "cancelled"
            await self.db.commit()

    async def settle(self, position_id: int, price: float) -> None:
        """Close an expired option at its intrinsic value."""
        async with _locks[self.user_id]:
            pos = await self.db.get(Position, position_id, populate_existing=True)
            if not pos:
                return
            product = await market.product(pos.symbol)
            diff = price - product["strike"]
            value = max(diff if product["type"] == "call_options" else -diff, 0)
            realised = accounting.pnl(pos.entry, value, pos.size, product["contract_value"])
            (await self._user()).balance += realised
            self.db.add(Fill(user_id=self.user_id, book=pos.book, symbol=pos.symbol,
                             side="sell" if pos.size > 0 else "buy", size=abs(pos.size),
                             price=value, fee=0, realised=realised))
            self.db.add(Event(user_id=self.user_id, book=pos.book, message=f"Settled {pos.symbol} at {value:,.2f}"))
            self.book = pos.book
            await self._cancel_where(Order.symbol == pos.symbol, Order.book == pos.book)
            await self.db.delete(pos)
            await self.db.commit()

    async def positions(self, all_books: bool = False) -> list[dict]:
        query = select(Position).where(Position.user_id == self.user_id).execution_options(populate_existing=True)
        if not all_books:
            query = query.where(Position.book == self.book)
        out = []
        for p in await self.db.scalars(query):
            product = await market.product(p.symbol)
            try:
                tick = await market.ticker(p.symbol)
            except MarketError:  # expired and awaiting settlement: show it at entry price
                spot = (await market.ticker(f"{product['underlying']}USD"))["spot"]
                tick = {"mark": p.entry, "spot": spot}
            out.append({"book": p.book, "symbol": p.symbol, "size": p.size, "entry": p.entry,
                        "mark": tick["mark"], "leverage": p.leverage,
                        "unrealised": accounting.pnl(p.entry, tick["mark"], p.size, product["contract_value"]),
                        "margin": accounting.margin(product, p.size, p.entry, tick["spot"], p.leverage)})
        return out

    async def balance(self) -> dict:
        user = await self._user()
        positions = await self.positions(all_books=True)
        unrealised = sum(p["unrealised"] for p in positions)
        used = sum(p["margin"] for p in positions)
        equity = user.balance + unrealised
        return {"balance": user.balance, "equity": equity, "unrealised": unrealised,
                "used_margin": used, "available": equity - used, "halted": bool(user.halted)}
