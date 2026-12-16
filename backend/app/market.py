"""Market data. DeltaMarket reads Delta Exchange India's public API.
DemoMarket makes up repeatable prices so the app works with no network."""
import hashlib
import math
import re
import time
from datetime import datetime, timedelta, timezone

import httpx

from . import config

RESOLUTIONS = {"1m": 60, "5m": 300, "15m": 900, "1h": 3600, "4h": 14400, "1d": 86400}


class MarketError(Exception):
    pass


def _num(value, default=0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


class Market:
    name = "base"

    async def product(self, symbol: str) -> dict:
        for p in await self.products():
            if p["symbol"] == symbol:
                return p
        raise MarketError(f"Unknown or expired contract: {symbol}")

    async def search(self, query: str, limit: int = 20) -> list[dict]:
        q = query.upper()
        hits = [p for p in await self.products() if q in p["symbol"]]
        hits.sort(key=lambda p: (p["symbol"] != q, not p["symbol"].startswith(q),
                                 p["type"] != "perpetual_futures",
                                 p["underlying"] not in ("BTC", "ETH"), p["symbol"]))
        return hits[:limit]


class DeltaMarket(Market):
    name = "delta"

    def __init__(self, transport=None):
        self.http = httpx.AsyncClient(base_url=config.DELTA_URL, timeout=10, transport=transport,
                                      headers={"User-Agent": "SmartAlgo/1.0", "Accept": "application/json"})
        self._cache: dict[str, tuple[float, object]] = {}

    async def _get(self, path: str, ttl: float, params: dict | None = None):
        key = f"{path}?{sorted((params or {}).items())}"
        hit = self._cache.get(key)
        if hit and time.time() - hit[0] < ttl:
            return hit[1]
        try:
            res = await self.http.get(path, params=params)
            res.raise_for_status()
            body = res.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise MarketError(f"Delta Exchange is not reachable ({type(exc).__name__}).") from exc
        self._cache[key] = (time.time(), body)
        if len(self._cache) > 500:
            self._cache.pop(next(iter(self._cache)))
        return body

    async def products(self) -> list[dict]:
        items, after = [], None
        while True:
            params = {"page_size": 500, "states": "live"}
            if after:
                params["after"] = after
            body = await self._get("/v2/products", 600, params)
            items += body["result"]
            after = (body.get("meta") or {}).get("after")
            if not after:
                break
        wanted = ("perpetual_futures", "futures", "call_options", "put_options")
        return [self._product(p) for p in items if p.get("contract_type") in wanted]

    @staticmethod
    def _product(p: dict) -> dict:
        return {
            "symbol": p["symbol"],
            "type": p["contract_type"],
            "underlying": (p.get("underlying_asset") or {}).get("symbol", ""),
            "contract_value": _num(p.get("contract_value"), 1),
            "taker_fee": _num(p.get("taker_commission_rate"), 0.0005),
            "strike": _num(p.get("strike_price")),
            "expiry": p.get("settlement_time"),
        }

    async def product(self, symbol: str) -> dict:
        try:
            return await super().product(symbol)
        except MarketError:
            # Expired contracts leave the live list but can still be open in a paper book.
            if not re.fullmatch(r"[A-Za-z0-9_.-]+", symbol):
                raise
            body = await self._get(f"/v2/products/{symbol}", 60)
            return self._product(body["result"])

    @staticmethod
    def _ticker(t: dict) -> dict:
        quotes, greeks = t.get("quotes") or {}, t.get("greeks") or {}
        mark = _num(t.get("mark_price"))
        return {
            "symbol": t["symbol"], "mark": mark, "spot": _num(t.get("spot_price")),
            "bid": _num(quotes.get("best_bid")), "ask": _num(quotes.get("best_ask")),
            "iv": _num(quotes.get("ask_iv")), "open": _num(t.get("open")), "last": _num(t.get("close"), mark),
            **{g: _num(greeks.get(g)) for g in ("delta", "gamma", "theta", "vega")},
        }

    async def ticker(self, symbol: str) -> dict:
        # One request for all tickers keeps us well inside Delta's rate limit.
        body = await self._get("/v2/tickers", 1.5)
        for row in body["result"]:
            if row["symbol"] == symbol:
                return self._ticker(row)
        raise MarketError(f"No live price for {symbol}.")

    async def candles(self, symbol: str, resolution: str, count: int = 300) -> list[dict]:
        await self.product(symbol)
        step = RESOLUTIONS[resolution]
        end = int(time.time())
        body = await self._get("/v2/history/candles", 5, {
            "symbol": symbol, "resolution": resolution,
            "start": (end // step - count) * step, "end": (end // 5) * 5})
        rows = [{k: _num(c[k]) for k in ("time", "open", "high", "low", "close", "volume")}
                for c in body["result"]]
        return sorted(rows, key=lambda c: c["time"])

    async def settlement_price(self, product: dict) -> float:
        body = await self._get(f"/v2/products/{product['symbol']}", 30)
        price = _num(body["result"].get("settlement_price"))
        if not price:
            raise MarketError("Settlement price is not published yet.")
        return price


class DemoMarket(Market):
    name = "demo"
    BASE = {"BTC": (90000.0, 0.001, 200), "ETH": (3000.0, 0.01, 20), "SOL": (140.0, 1.0, 2)}
    IV = 0.55

    def __init__(self, clock=time.time):
        self.clock = clock

    def spot(self, asset: str, t: float) -> float:
        base = self.BASE[asset][0]
        seed = int(hashlib.sha256(asset.encode()).hexdigest()[:6], 16)
        wave = sum(amp * math.sin(2 * math.pi * t / period + seed * period)
                   for amp, period in ((.035, 345600), (.015, 43200), (.007, 5400), (.002, 600), (.0006, 47)))
        return round(base * (1 + wave), 2)

    def _expiries(self) -> list[datetime]:
        now = datetime.fromtimestamp(self.clock(), timezone.utc)
        first = now.replace(hour=12, minute=0, second=0, microsecond=0)  # 17:30 IST
        if first <= now:
            first += timedelta(days=1)
        return [first + timedelta(days=d) for d in (0, 1, 7)]

    async def products(self) -> list[dict]:
        out = []
        for asset, (base, cv, gap) in self.BASE.items():
            common = {"underlying": asset, "contract_value": cv, "taker_fee": 0.0005}
            out.append({"symbol": f"{asset}USD", "type": "perpetual_futures", "strike": 0, "expiry": None, **common})
            if asset == "SOL":
                continue
            atm = round(self.spot(asset, self.clock()) / gap) * gap
            for expiry in self._expiries():
                for i in range(-12, 13):
                    strike = atm + i * gap
                    for letter, kind in (("C", "call_options"), ("P", "put_options")):
                        out.append({"symbol": f"{letter}-{asset}-{strike:.0f}-{expiry:%d%m%y}", "type": kind,
                                    "strike": strike, "expiry": expiry.strftime("%Y-%m-%dT%H:%M:%SZ"), **common})
        return out

    async def product(self, symbol: str) -> dict:
        parts = symbol.split("-")
        if len(parts) == 4 and parts[1] in self.BASE:
            # Rebuild from the symbol, so an open position survives the strike list moving.
            letter, asset, strike, date = parts
            try:
                expiry = datetime.strptime(date, "%d%m%y").replace(hour=12, tzinfo=timezone.utc)
                return {"symbol": symbol, "type": "call_options" if letter == "C" else "put_options",
                        "underlying": asset, "contract_value": self.BASE[asset][1], "taker_fee": 0.0005,
                        "strike": float(strike), "expiry": expiry.strftime("%Y-%m-%dT%H:%M:%SZ")}
            except ValueError:
                raise MarketError(f"Unknown contract: {symbol}")
        return await super().product(symbol)

    async def ticker(self, symbol: str) -> dict:
        p, t = await self.product(symbol), self.clock()
        spot = self.spot(p["underlying"], t)
        greeks = {"delta": 1.0, "gamma": 0.0, "theta": 0.0, "vega": 0.0}
        iv, mark, half = 0.0, spot, spot * 0.0001
        if p["strike"]:
            expiry = datetime.fromisoformat(p["expiry"].replace("Z", "+00:00")).timestamp()
            years = max(expiry - t, 60) / 31_536_000
            k, iv = p["strike"], self.IV
            root = iv * math.sqrt(years)
            d1 = (math.log(spot / k) + iv * iv * years / 2) / root
            cdf = lambda x: (1 + math.erf(x / math.sqrt(2))) / 2
            pdf = math.exp(-d1 * d1 / 2) / math.sqrt(2 * math.pi)
            call = spot * cdf(d1) - k * cdf(d1 - root)
            is_call = p["type"] == "call_options"
            mark = max(call if is_call else call - spot + k, 0.01)
            half = max(mark * 0.01, 0.01)
            greeks = {"delta": cdf(d1) if is_call else cdf(d1) - 1, "gamma": pdf / (spot * root),
                      "theta": -spot * pdf * iv / (2 * math.sqrt(years)) / 365,
                      "vega": spot * pdf * math.sqrt(years) / 100}
        day = self.spot(p["underlying"], t - 86400)
        return {"symbol": symbol, "mark": round(mark, 4), "spot": spot, "bid": round(mark - half, 4),
                "ask": round(mark + half, 4), "iv": iv, "open": day if not p["strike"] else 0,
                "last": round(mark, 4), **greeks}

    async def candles(self, symbol: str, resolution: str, count: int = 300) -> list[dict]:
        p = await self.product(symbol)
        step, now = RESOLUTIONS[resolution], self.clock()
        rows = []
        for i in range(count - 1, -1, -1):
            start = (int(now) // step - i) * step
            points = [self.spot(p["underlying"], min(start + step * j / 12, now)) for j in range(13)]
            rows.append({"time": start, "open": points[0], "high": max(points), "low": min(points),
                         "close": points[-1], "volume": 100 + (start // step) % 50})
        return rows

    async def settlement_price(self, product: dict) -> float:
        expiry = datetime.fromisoformat(product["expiry"].replace("Z", "+00:00")).timestamp()
        return self.spot(product["underlying"], expiry)


market: Market = DemoMarket() if config.MARKET_DATA == "demo" else DeltaMarket()
