from typing import Literal

from pydantic import BaseModel, Field

from .base import BaseStrategy, register
from .indicators import ema, supertrend


class FuturesParams(BaseModel):
    symbol: Literal["BTCUSD", "ETHUSD", "SOLUSD"] = "BTCUSD"
    timeframe: Literal["1m", "5m", "15m", "1h"] = "5m"
    size: int = Field(10, ge=1, le=10000, title="Contracts")
    leverage: int = Field(10, ge=1, le=100)
    stop_loss_pct: float = Field(1.0, ge=0, le=50, title="Stop-loss % (0 = off)")
    take_profit_pct: float = Field(2.0, ge=0, le=100, title="Target % (0 = off)")


class _Trend(BaseStrategy):
    """Flip long or short when the signal changes on a closed candle."""

    def signal(self, candles) -> int:
        raise NotImplementedError

    async def on_tick(self) -> None:
        p = self.params
        candles = await self.closed_candles(p.symbol, p.timeframe)
        direction = self.signal(candles)
        previous = self.state.get("direction")
        positions = await self.broker.positions()
        if positions:
            pos = positions[0]
            move = (pos["mark"] / pos["entry"] - 1) * 100 * (1 if pos["size"] > 0 else -1)
            if p.stop_loss_pct and move <= -p.stop_loss_pct:
                await self.log(f"Stop-loss hit ({move:.2f}%)")
                await self.close_all()
                positions = []
            elif p.take_profit_pct and move >= p.take_profit_pct:
                await self.log(f"Target hit ({move:.2f}%)")
                await self.close_all()
                positions = []
        if previous is None:  # first run: wait for the next change instead of chasing
            self.state["direction"] = direction
            await self.log(f"Watching {p.symbol}; current trend is {'up' if direction > 0 else 'down'}")
            return
        if direction == previous:
            return
        if positions:
            await self.close_all()
        await self.order(p.symbol, "buy" if direction > 0 else "sell", p.size, leverage=p.leverage)
        self.state["direction"] = direction


class EmaParams(FuturesParams):
    fast: int = Field(9, ge=2, le=100, title="Fast EMA")
    slow: int = Field(21, ge=3, le=200, title="Slow EMA")


@register
class EmaCrossover(_Trend):
    key, name = "ema_crossover", "EMA Crossover"
    description = "Goes long when the fast EMA crosses above the slow EMA, short when it crosses below."
    Params = EmaParams

    def signal(self, candles):
        closes = [c["close"] for c in candles]
        return 1 if ema(closes, self.params.fast)[-1] > ema(closes, self.params.slow)[-1] else -1


class SupertrendParams(FuturesParams):
    period: int = Field(10, ge=2, le=100, title="ATR period")
    multiplier: float = Field(3.0, ge=0.5, le=10)


@register
class SupertrendFlip(_Trend):
    key, name = "supertrend", "Supertrend Flip"
    description = "Follows the Supertrend indicator and reverses when it flips."
    Params = SupertrendParams

    def signal(self, candles):
        return supertrend(candles, self.params.period, self.params.multiplier)[-1]
