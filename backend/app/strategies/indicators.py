def ema(values: list[float], period: int) -> list[float]:
    k, out = 2 / (period + 1), []
    for v in values:
        out.append(v if not out else v * k + out[-1] * (1 - k))
    return out


def supertrend(candles: list[dict], period: int = 10, multiplier: float = 3) -> list[int]:
    """Returns the trend for each candle: 1 up, -1 down."""
    atr, upper, lower, trend, out = 0.0, 0.0, 0.0, 1, []
    for i, c in enumerate(candles):
        prev = candles[i - 1]["close"] if i else c["close"]
        tr = max(c["high"] - c["low"], abs(c["high"] - prev), abs(c["low"] - prev))
        atr = (atr * min(i, period - 1) + tr) / (min(i, period - 1) + 1)
        mid = (c["high"] + c["low"]) / 2
        up, down = mid + multiplier * atr, mid - multiplier * atr
        new_upper = up if i == 0 or up < upper or prev > upper else upper
        new_lower = down if i == 0 or down > lower or prev < lower else lower
        if i:
            trend = 1 if c["close"] > upper else -1 if c["close"] < lower else trend
        upper, lower = new_upper, new_lower
        out.append(trend)
    return out
