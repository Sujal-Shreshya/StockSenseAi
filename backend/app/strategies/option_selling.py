from typing import Literal

from pydantic import BaseModel, Field

from ..market import market
from .base import BaseStrategy, register


class OptionParams(BaseModel):
    underlying: Literal["BTC", "ETH"] = "BTC"
    size: int = Field(10, ge=1, le=10000, title="Contracts per leg")
    stop_loss_pct: float = Field(30, ge=1, le=300, title="Stop-loss (% of premium collected)")
    target_pct: float = Field(50, ge=1, le=100, title="Target (% of premium collected)")


class _ShortPremium(BaseStrategy):
    """Enter once on the nearest expiry, exit on stop-loss or target."""

    def legs(self) -> list[tuple[str, str, int]]:
        """(side, call_options|put_options, strikes away from ATM). Bought legs come first."""
        raise NotImplementedError

    async def _enter(self) -> None:
        under = self.params.underlying
        spot = (await market.ticker(f"{under}USD"))["spot"]
        options = [p for p in await market.products() if p["underlying"] == under and p["type"].endswith("options")]
        expiry = min(p["expiry"] for p in options)
        chain = [p for p in options if p["expiry"] == expiry]
        strikes = sorted({p["strike"] for p in chain})
        atm = min(range(len(strikes)), key=lambda i: abs(strikes[i] - spot))
        premium = 0.0
        try:
            for side, kind, offset in self.legs():
                index = atm + (offset if kind == "call_options" else -offset)
                strike = strikes[max(0, min(index, len(strikes) - 1))]
                symbol = next(p["symbol"] for p in chain if p["strike"] == strike and p["type"] == kind)
                order = await self.order(symbol, side, self.params.size)
                cv = (await market.product(symbol))["contract_value"]
                premium += order.fill_price * self.params.size * cv * (1 if side == "sell" else -1)
        except Exception:
            await self.close_all()  # never leave half a structure open
            raise
        self.state.update(entered=True, premium=premium)
        await self.log(f"Entered; net premium collected ${premium:,.2f}")

    async def on_tick(self) -> None:
        if not self.state.get("entered"):
            await self._enter()
            return
        positions = await self.broker.positions()
        if not positions or self.state.get("done"):
            return
        gain = sum(p["unrealised"] for p in positions)
        premium = self.state["premium"]
        if gain <= -premium * self.params.stop_loss_pct / 100 or gain >= premium * self.params.target_pct / 100:
            await self.log(f"{'Target' if gain > 0 else 'Stop-loss'} reached (${gain:,.2f})")
            await self.close_all()
            self.state["done"] = True


@register
class ShortStraddle(_ShortPremium):
    key, name, Params = "short_straddle", "Short Straddle", OptionParams
    description = "Sells the at-the-money call and put of the nearest expiry. Profits if price stays still."

    def legs(self):
        return [("sell", "call_options", 0), ("sell", "put_options", 0)]


class CondorParams(OptionParams):
    short_distance: int = Field(3, ge=1, le=8, title="Sold strikes from ATM")
    wing_width: int = Field(3, ge=1, le=4, title="Wing width (strikes)")


@register
class IronCondor(_ShortPremium):
    key, name, Params = "iron_condor", "Iron Condor", CondorParams
    description = "Sells an out-of-the-money call and put, and buys further ones to limit the loss."

    def legs(self):
        near, far = self.params.short_distance, self.params.short_distance + self.params.wing_width
        return [("buy", "call_options", far), ("buy", "put_options", far),
                ("sell", "call_options", near), ("sell", "put_options", near)]
