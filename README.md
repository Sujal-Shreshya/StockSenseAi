# StockSense AI

**StockSense AI: A Real-Time Stock Market Analysis and AI-Powered Investment Insight Platform** is a MERN end-semester project for exploring Indian and US equities, comparing technical indicators, asking questions about retrieved market data, and practicing trades with virtual money.

> Paper trading only. The app does not connect to a broker or place real orders. Market data can be delayed or unavailable depending on the provider plan. The no-key demo feed is explicitly labeled and is not live market data. AI output is educational and is not a prediction or personalized investment advice.

## Start the app

Requirements: Node.js 20.19+ or 22.12+, npm, and MongoDB Atlas or Docker Desktop.

1. Start the MongoDB replica set:

   ```sh
   docker compose up -d --wait mongo
   ```

   Or use MongoDB Atlas by changing `MONGODB_URI` in `server/.env`.

2. Run `run.bat` on Windows or `./run.sh` on macOS/Linux. The first run creates `server/.env` from the example and installs the npm workspaces.

3. Open [http://localhost:5173](http://localhost:5173). Register the first account to get the project administrator role. It receives separate starting balances of **₹10,00,000** and **$100,000**.

The API runs on port 5000. The Vite development server proxies API and Socket.IO traffic to it. For a production-style local build, run `npm run build` and then `npm start`; the Express server serves `frontend/dist`.

## Provider keys

Copy `server/.env.example` to `server/.env` and set the keys on the server only.

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB Atlas URI or the included local replica set URI |
| `JWT_SECRET` | Long random secret for signed, HttpOnly login cookies |
| `TWELVE_DATA_API_KEY` | Primary quote and historical data provider |
| `TWELVE_DATA_REALTIME` | Set `true` only if your Twelve Data plan returns real-time quotes; otherwise the UI labels provider timing as plan-dependent |
| `TWELVE_DATA_STREAM_MAX_SYMBOLS` | Maximum distinct stock charts streamed at once; keep this within your plan's WebSocket allowance (default `8`) |
| `OPENAI_API_KEY` | Optional OpenAI Responses API for generated analysis and chat |
| `OPENAI_MODEL` | Model name, default `gpt-4.1-mini` |
| `GEMINI_API_KEY` | Optional Gemini API key; takes priority when both AI providers are configured |
| `GEMINI_MODEL` | Gemini model name, default `gemini-3.8-flash` |
| `NEWS_API_KEY` | Reserved for a news provider adapter; the current feed uses verified Yahoo Finance article links |
| `MARKET_DATA` | Set to `demo` to force the clearly labeled demo feed |
| `ADMIN_EMAIL` | Optional email to grant the administrator role at registration |
| `RESET_EMAIL_WEBHOOK` | Optional private email-delivery webhook for password resets |

When Twelve Data is unavailable, the app tries Yahoo Finance's latest available feed and labels it as delayed. If neither provider returns data, it shows the labeled demo feed. AI endpoints use Gemini when `GEMINI_API_KEY` is configured, otherwise OpenAI when `OPENAI_API_KEY` is configured; when neither is set, they use an explainable indicator-based fallback. No fake news headlines are generated; the news page shows an empty state when the provider has no articles.

## Main modules

- **Market dashboard and explorer:** Indian NSE and US NASDAQ/NYSE equities, market indices, movers, price history, exchange filters, and source timestamps.
- **Stock intelligence:** RSI, MACD, SMA/EMA, Bollinger bands, average volume, annualized historical volatility, and recent support/resistance observations. Each signal shows the indicators behind it.
- **AI assistant and comparison:** Gemini or OpenAI when configured, with a data-backed rules fallback when neither is set. Prompts pass retrieved market snapshots and instruct the model not to invent figures or news.
- **Paper trading:** Separate INR and USD cash accounts, virtual buy/sell orders, weighted average cost, realized and unrealized P&L, and transaction history. Atlas and the included Docker setup use MongoDB transactions.
- **Watchlist, portfolio risk, and news:** Saved symbols, sector exposure, concentration and drawdown methodology, and linked provider headlines.
- **Accounts and administration:** Password hashing, JWT HttpOnly cookies, reset flow, first-account administrator bootstrap, protected admin routes, and basic application statistics.
- **Real-time chart:** The selected stock detail page subscribes to Twelve Data's server-side WebSocket feed. Incoming provider ticks update the current candlestick and headline quote. This requires a valid Twelve Data key and real-time access for the selected exchange and symbol. Otherwise the chart stays on its timestamped historical bars and marks the stream unavailable. Dashboard and watchlist updates use a 20-second REST polling fallback.

## System design

```mermaid
flowchart LR
  U[User browser] --> W[React + Vite frontend]
  W -->|REST and HttpOnly session cookie| E[Express API]
  W <-->|Socket.IO updates| E
  E --> M[(MongoDB Atlas or local replica set)]
  E --> T[Twelve Data]
  E --> Y[Yahoo Finance fallback]
  E --> O[Gemini Interactions API or OpenAI Responses API]
```

The browser only calls the StockSense API. Market and AI credentials stay in the server environment. MongoDB stores accounts, separate currency portfolios, holdings, trades, watchlists, cached market data, AI analyses, news and notifications. A unique index protects each user's holding and watchlist entry from duplicates. Paper orders run inside MongoDB transactions.

## Viva demonstration

1. Start MongoDB and run `run.bat` on Windows (or `./run.sh` on macOS/Linux). The first account and any account matching `ADMIN_EMAIL` receive the administrator role.
2. Show the dashboard and point out the market source label and update time. If configured providers cannot return data, the app clearly labels its sample feed as demo data.
3. Open a stock such as `RELIANCE` or `NVDA`, change the chart period, and explain RSI, MACD, moving averages, volatility and the displayed signal evidence.
4. Add a symbol to the watchlist, compare two stocks, and ask the AI assistant a question about the selected stock.
5. Place a paper buy in the Indian or US account. Show the updated virtual balance, holding, trade history, portfolio and risk summary.
6. Open the Admin console to show user management, supported symbols and platform statistics. All trades remain virtual.

Useful explanation for the analysis demo: the technical snapshot is calculated from the retrieved historical candles. Signal text lists the indicators used, and the page shows the market source and timestamp so the demo feed is not mistaken for a live quote.

## Tests

Run `npm test` from the project root. The offline Node test suite covers virtual cash protection, average purchase price, realized profit/loss, oversell prevention, quantity validation, technical indicator calculations, explanation evidence and insufficient history. API, database, market-provider and Gemini/OpenAI flows require the corresponding local database and credentials to exercise end to end.

## Structure

```text
frontend/             React + JavaScript + Vite, Tailwind, charts and UI
server/src/models/    Mongoose schemas and indexes
server/src/routes/    Validated REST endpoints
server/src/services/  Market, AI, news, indicators and paper trading logic
server/src/middleware Authentication and role checks
docker-compose.yml    Local single-node MongoDB replica set
```

The original `backend/` directory from the supplied SmartAlgo project is retained as a reference. StockSense does not run it; the active API is under `server/`.

## API overview

The API is mounted under `/api`:

- `/auth`, `/profile`
- `/market/overview`, `/market/search`, `/market/quote/:symbol`, `/market/history/:symbol`, `/market/indicators/:symbol`
- `/ai/analyze`, `/ai/chat`, `/ai/compare`, `/ai/history`
- `/trading/accounts`, `/trading/buy`, `/trading/sell`, `/trading/history`
- `/portfolio`, `/portfolio/performance`, `/watchlist`, `/news`, `/risk/portfolio`
- `/admin/users`, `/admin/statistics`

## Deployment notes

Use MongoDB Atlas for a hosted deployment because paper trades use multi-document MongoDB transactions. Set the production environment variables in Render, including a restricted Atlas URI, a strong `JWT_SECRET`, `FRONTEND_URL`, and provider keys. Build the frontend with `npm run build`; serve it from Express or deploy it separately to Vercel and point the Vite/API client to the deployed backend. Never put provider secrets in frontend variables.

Twelve Data's quote, time-series and WebSocket endpoints are used behind a provider adapter; access, exchange coverage, and refresh frequency depend on the subscription. Gemini calls use the Interactions API from the server, or OpenAI uses the Responses API when Gemini is not configured. See the [Twelve Data API documentation](https://twelvedata.com/docs), [Twelve Data WebSocket guide](https://twelvedata.com/docs/websocket/websocket-getting-started), [Gemini Interactions API documentation](https://ai.google.dev/gemini-api/docs/text-generation), and [OpenAI Responses API reference](https://developers.openai.com/api/reference/resources/responses/methods/create).
