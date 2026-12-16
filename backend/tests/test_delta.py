import asyncio

import httpx

from app.market import DeltaMarket

PRODUCT = {"symbol": "BTCUSD", "contract_type": "perpetual_futures", "contract_value": "0.001",
           "taker_commission_rate": "0.0005", "underlying_asset": {"symbol": "BTC"}}
EXPIRED = {**PRODUCT, "symbol": "C-BTC-90000-010126", "contract_type": "call_options",
           "strike_price": "90000", "settlement_price": "91000"}
TICKER = {"symbol": "BTCUSD", "mark_price": "90000", "spot_price": "89990",
          "quotes": {"best_bid": "89999", "best_ask": "90001"}}


def handler(request: httpx.Request) -> httpx.Response:
    path = request.url.path
    result = ([PRODUCT] if path == "/v2/products" else [TICKER] if path == "/v2/tickers"
              else EXPIRED if path.startswith("/v2/products/") else
              [{"time": 2, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1},
               {"time": 1, "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1}])
    return httpx.Response(200, json={"result": result})


def test_delta_responses_are_parsed_without_network():
    async def run():
        m = DeltaMarket(transport=httpx.MockTransport(handler))
        tick = await m.ticker("BTCUSD")
        assert (tick["bid"], tick["ask"], tick["mark"]) == (89999, 90001, 90000)
        assert [c["time"] for c in await m.candles("BTCUSD", "1m")] == [1, 2]
        expired = await m.product("C-BTC-90000-010126")
        assert expired["strike"] == 90000
        assert await m.settlement_price(expired) == 91000

    asyncio.run(run())
