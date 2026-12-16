import axios from 'axios'
import StockDataCache from './models/StockDataCache.js'

const EQUITIES = [
  { symbol: 'AAPL', name: 'Apple Inc.', sector: 'Technology', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'AAPL', base: 229.40, move: 0.84 },
  { symbol: 'MSFT', name: 'Microsoft Corporation', sector: 'Technology', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'MSFT', base: 425.35, move: 0.46 },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', sector: 'Semiconductors', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'NVDA', base: 142.73, move: 2.14 },
  { symbol: 'GOOGL', name: 'Alphabet Inc.', sector: 'Communication', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'GOOGL', base: 176.82, move: -0.38 },
  { symbol: 'AMZN', name: 'Amazon.com, Inc.', sector: 'Consumer', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'AMZN', base: 219.42, move: 1.12 },
  { symbol: 'META', name: 'Meta Platforms, Inc.', sector: 'Communication', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'META', base: 638.41, move: 0.27 },
  { symbol: 'TSLA', name: 'Tesla, Inc.', sector: 'Automotive', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'TSLA', base: 352.56, move: -1.74 },
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', sector: 'Financials', market: 'US', exchange: 'NYSE', currency: 'USD', yahoo: 'JPM', base: 272.91, move: 0.31 },
  { symbol: 'NFLX', name: 'Netflix, Inc.', sector: 'Entertainment', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'NFLX', base: 934.78, move: -0.62 },
  { symbol: 'AMD', name: 'Advanced Micro Devices, Inc.', sector: 'Semiconductors', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: 'AMD', base: 119.37, move: 1.36 },
  { symbol: 'RELIANCE', name: 'Reliance Industries Ltd.', sector: 'Energy & Retail', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'RELIANCE.NS', base: 1268.50, move: 0.78 },
  { symbol: 'TCS', name: 'Tata Consultancy Services Ltd.', sector: 'Information Technology', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'TCS.NS', base: 3384.20, move: -0.42 },
  { symbol: 'HDFCBANK', name: 'HDFC Bank Ltd.', sector: 'Financials', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'HDFCBANK.NS', base: 1692.70, move: 0.36 },
  { symbol: 'INFY', name: 'Infosys Ltd.', sector: 'Information Technology', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'INFY.NS', base: 1552.40, move: 1.05 },
  { symbol: 'ICICIBANK', name: 'ICICI Bank Ltd.', sector: 'Financials', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'ICICIBANK.NS', base: 1322.10, move: 0.23 },
  { symbol: 'LT', name: 'Larsen & Toubro Ltd.', sector: 'Industrials', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'LT.NS', base: 3564.00, move: 0.62 },
  { symbol: 'SBIN', name: 'State Bank of India', sector: 'Financials', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'SBIN.NS', base: 802.35, move: -0.55 },
  { symbol: 'TATAMOTORS', name: 'Tata Motors Ltd.', sector: 'Automotive', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: 'TATAMOTORS.NS', base: 688.70, move: -1.22 },
]

const INDEXES = [
  { symbol: 'NIFTY', name: 'NIFTY 50', sector: 'Index', market: 'IN', exchange: 'NSE', currency: 'INR', yahoo: '^NSEI', base: 24125, move: 0.36, providerSymbol: 'NIFTY 50' },
  { symbol: 'SENSEX', name: 'S&P BSE SENSEX', sector: 'Index', market: 'IN', exchange: 'BSE', currency: 'INR', yahoo: '^BSESN', base: 79384, move: 0.28, providerSymbol: 'SENSEX' },
  { symbol: 'SPX', name: 'S&P 500', sector: 'Index', market: 'US', exchange: 'NYSE', currency: 'USD', yahoo: '^GSPC', base: 5930, move: 0.42, providerSymbol: 'SPX' },
  { symbol: 'IXIC', name: 'NASDAQ Composite', sector: 'Index', market: 'US', exchange: 'NASDAQ', currency: 'USD', yahoo: '^IXIC', base: 19420, move: 0.65, providerSymbol: 'IXIC' },
]

const catalog = [...EQUITIES, ...INDEXES]
const lookup = new Map(catalog.map((item) => [item.symbol, item]))
const memoryCache = new Map()
const disabledSymbols = new Set()
const CACHE_MS = 30_000

export const supportedStocks = EQUITIES
export const supportedIndexes = INDEXES
export function stockInfo(symbol) {
  const normalized = String(symbol ?? '').trim().toUpperCase()
  return disabledSymbols.has(normalized) ? null : lookup.get(normalized) ?? null
}
export function setSymbolEnabled(symbol, enabled) {
  const normalized = String(symbol ?? '').trim().toUpperCase()
  if (enabled) disabledSymbols.delete(normalized)
  else disabledSymbols.add(normalized)
}
export function symbolCatalog() { return EQUITIES.map((item) => ({ ...item, enabled: !disabledSymbols.has(item.symbol) })) }
export function normalizeSymbol(symbol) { return String(symbol ?? '').trim().toUpperCase() }

async function cached(key, ttlMs, load) {
  const cachedItem = memoryCache.get(key)
  if (cachedItem && cachedItem.expiresAt > Date.now()) return cachedItem.payload
  try {
    const persisted = await StockDataCache.findOne({ key, expiresAt: { $gt: new Date() } }).lean()
    if (persisted) {
      memoryCache.set(key, { payload: persisted.payload, expiresAt: Date.now() + Math.min(ttlMs, 30_000) })
      return persisted.payload
    }
  } catch { /* The short lived in-process cache remains available if Mongo cache reads fail. */ }
  const payload = await load()
  const expiresAt = new Date(Date.now() + ttlMs)
  memoryCache.set(key, { payload, expiresAt: expiresAt.getTime() })
  StockDataCache.updateOne({ key }, { $set: { key, symbol: key.split(':')[1] ?? key, payload, expiresAt } }, { upsert: true }).catch(() => {})
  return payload
}

function formatQuote(info, raw, source) {
  const price = Number(raw.price)
  const previousClose = Number(raw.previousClose)
  if (!Number.isFinite(price) || !Number.isFinite(previousClose)) throw new Error('Market provider returned an incomplete quote.')
  const change = price - previousClose
  return {
    ...info, price, previousClose, change,
    changePercent: previousClose ? change / previousClose * 100 : 0,
    open: Number(raw.open ?? price), high: Number(raw.high ?? price), low: Number(raw.low ?? price),
    volume: Number(raw.volume ?? 0), marketCap: raw.marketCap ? Number(raw.marketCap) : null,
    peRatio: raw.peRatio ? Number(raw.peRatio) : null,
    source, isDemo: source.startsWith('Demo'),
    live: source.includes('real-time'), delayed: source.includes('delayed') || source.includes('plan-dependent') || source.startsWith('Demo'),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  }
}

async function fromTwelveData(info) {
  const apiKey = process.env.TWELVE_DATA_API_KEY
  if (!apiKey) throw new Error('Twelve Data API key is not configured.')
  const response = await axios.get('https://api.twelvedata.com/quote', {
    params: { symbol: info.providerSymbol ?? info.symbol, exchange: info.exchange, apikey: apiKey }, timeout: 7000,
  })
  const q = response.data
  if (!q || q.status === 'error' || q.code) throw new Error(q?.message ?? 'Twelve Data quote unavailable.')
  return formatQuote(info, {
    price: q.close, previousClose: q.previous_close, open: q.open, high: q.high,
    low: q.low, volume: q.volume, marketCap: q.market_cap, peRatio: q.pe,
    updatedAt: q.datetime ? new Date(q.datetime).toISOString() : undefined,
  }, process.env.TWELVE_DATA_REALTIME === 'true' ? 'Twelve Data · real-time plan' : 'Twelve Data · subscription dependent')
}

async function fromYahoo(info) {
  const range = '5d'
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(info.yahoo)}?range=${range}&interval=1d`
  const response = await axios.get(url, { timeout: 7000, headers: { 'User-Agent': 'Mozilla/5.0 StockSense/1.0' } })
  const result = response.data?.chart?.result?.[0]
  if (!result) throw new Error('Yahoo Finance quote unavailable.')
  const meta = result.meta
  const quote = result.indicators?.quote?.[0]
  return formatQuote(info, {
    price: meta.regularMarketPrice ?? quote?.close?.at(-1),
    previousClose: meta.chartPreviousClose ?? meta.previousClose ?? quote?.close?.at(-2),
    open: meta.regularMarketDayOpen ?? quote?.open?.at(-1),
    high: meta.regularMarketDayHigh ?? quote?.high?.at(-1),
    low: meta.regularMarketDayLow ?? quote?.low?.at(-1),
    volume: meta.regularMarketVolume ?? quote?.volume?.at(-1), marketCap: meta.marketCap,
    updatedAt: meta.regularMarketTime ? new Date(meta.regularMarketTime * 1000).toISOString() : undefined,
  }, 'Yahoo Finance · delayed')
}

function demoQuote(info) {
  const phase = Date.now() / 60_000 + info.base
  const price = +(info.base * (1 + Math.sin(phase / 11) * 0.002)).toFixed(2)
  const changePercent = +(info.move + Math.sin(phase / 5) * 0.12).toFixed(2)
  const previousClose = +(price / (1 + changePercent / 100)).toFixed(2)
  return formatQuote(info, {
    price, previousClose, open: previousClose * 1.001,
    high: Math.max(price, previousClose) * 1.008,
    low: Math.min(price, previousClose) * 0.992,
    volume: 850_000 + Math.round(Math.abs(Math.sin(phase / 3)) * 6_800_000),
  }, 'Demo data · not live')
}

export async function getQuote(symbol) {
  const info = stockInfo(symbol)
  if (!info) return null
  return cached(`quote:${info.symbol}`, CACHE_MS, async () => {
    if (process.env.MARKET_DATA !== 'demo') {
      try { return await fromTwelveData(info) } catch (firstError) {
        try { return await fromYahoo(info) } catch {
          console.warn(`Market quote unavailable for ${info.symbol}: ${firstError.message}`)
        }
      }
    }
    return demoQuote(info)
  })
}

function periodSpec(period, candleInterval = 'default') {
  const normalizedPeriod = String(period).toUpperCase()
  const specs = {
    '1D': { range: '1d', interval: '5min', outputsize: 78, yahooInterval: '5m', seconds: 300, label: '5m' },
    '1W': { range: '5d', interval: '30min', outputsize: 70, yahooInterval: '30m', seconds: 1800, label: '30m' },
    '1M': { range: '1mo', interval: '1day', outputsize: 31, yahooInterval: '1d', seconds: 86400, label: '1D' },
    '3M': { range: '3mo', interval: '1day', outputsize: 92, yahooInterval: '1d', seconds: 86400, label: '1D' },
    '6M': { range: '6mo', interval: '1day', outputsize: 184, yahooInterval: '1d', seconds: 86400, label: '1D' },
    '1Y': { range: '1y', interval: '1day', outputsize: 260, yahooInterval: '1d', seconds: 86400, label: '1D' },
    '5Y': { range: '5y', interval: '1week', outputsize: 260, yahooInterval: '1wk', seconds: 604800, label: '1W' },
  }
  const base = specs[normalizedPeriod]
  if (!base) return null
  if (candleInterval === 'default') return base
  if (candleInterval === '15m' && ['1D', '1W'].includes(normalizedPeriod)) {
    return { ...base, interval: '15min', outputsize: normalizedPeriod === '1D' ? 32 : 160, yahooInterval: '15m', seconds: 900, label: '15m' }
  }
  return null
}

function demoHistory(info, period, spec) {
  const size = Math.min(spec.outputsize, 280)
  const seconds = spec.seconds
  const now = Math.floor(Date.now() / seconds) * seconds
  let previous = info.base * 0.93
  return Array.from({ length: size }, (_, index) => {
    const trend = Math.sin(index / 6 + info.base) * 0.015 + (index / size) * info.move / 60
    const close = +(info.base * (0.93 + index / size * 0.07 + trend)).toFixed(2)
    const open = previous
    const candle = {
      time: now - (size - 1 - index) * seconds, open,
      high: +(Math.max(open, close) * 1.006).toFixed(2),
      low: +(Math.min(open, close) * 0.994).toFixed(2), close,
      volume: 80_000 + Math.round(Math.abs(Math.sin(index + info.base)) * 900_000),
    }
    previous = close
    return candle
  })
}

async function twelveHistory(info, spec) {
  const key = process.env.TWELVE_DATA_API_KEY
  if (!key) throw new Error('Twelve Data API key is not configured.')
  const response = await axios.get('https://api.twelvedata.com/time_series', {
    params: { symbol: info.providerSymbol ?? info.symbol, exchange: info.exchange, interval: spec.interval, outputsize: spec.outputsize, apikey: key }, timeout: 9000,
  })
  const body = response.data
  if (!body?.values || body.status === 'error') throw new Error(body?.message ?? 'Twelve Data history unavailable.')
  return body.values.slice().reverse().map((value) => ({
    time: Math.floor(Date.parse(value.datetime) / 1000),
    open: Number(value.open), high: Number(value.high), low: Number(value.low), close: Number(value.close), volume: Number(value.volume ?? 0),
  }))
}

async function yahooHistory(info, spec) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(info.yahoo)}?range=${spec.range}&interval=${spec.yahooInterval}`
  const response = await axios.get(url, { timeout: 9000, headers: { 'User-Agent': 'Mozilla/5.0 StockSense/1.0' } })
  const result = response.data?.chart?.result?.[0]
  if (!result) throw new Error('Yahoo Finance history unavailable.')
  const q = result.indicators?.quote?.[0]
  return result.timestamp.flatMap((time, index) => {
    const values = [q?.open?.[index], q?.high?.[index], q?.low?.[index], q?.close?.[index]]
    return values.some((value) => value == null) ? [] : [{ time, open: values[0], high: values[1], low: values[2], close: values[3], volume: q?.volume?.[index] ?? 0 }]
  })
}

export async function getHistory(symbol, period = '3M', candleInterval = 'default') {
  const info = stockInfo(symbol)
  if (!info) return null
  const selectedPeriod = String(period).toUpperCase()
  const selectedInterval = String(candleInterval || 'default').toLowerCase()
  const spec = periodSpec(selectedPeriod, selectedInterval)
  if (!spec) throw new Error('Unsupported history period or candle interval.')
  const key = `history:${info.symbol}:${selectedPeriod}:${selectedInterval}`
  return cached(key, 5 * 60_000, async () => {
    if (process.env.MARKET_DATA !== 'demo') {
      if (process.env.TWELVE_DATA_API_KEY) {
        try { return { candles: await twelveHistory(info, spec), source: `Twelve Data · historical bars · ${spec.label}`, interval: spec.label, isDemo: false } }
        catch (error) { console.warn(`Twelve Data history unavailable for ${info.symbol}: ${error.message}`) }
      }
      try { return { candles: await yahooHistory(info, spec), source: `Yahoo Finance · historical bars · ${spec.label}`, interval: spec.label, isDemo: false } }
      catch { /* Explicitly labeled fallback below. */ }
    }
    return { candles: demoHistory(info, selectedPeriod, spec), source: `Demo history · ${spec.label} · not live`, interval: spec.label, isDemo: true }
  })
}

export async function getStock(symbol, period = '3M') {
  const [quote, history] = await Promise.all([getQuote(symbol), getHistory(symbol, period)])
  if (!quote || !history) return null
  return {
    ...quote, candles: history.candles, historySource: history.source,
    isDemo: quote.isDemo || history.isDemo,
    historyIsDemo: history.isDemo,
  }
}

export async function searchStocks({ q = '', market = '', exchange = '' } = {}) {
  const query = String(q).trim().toLowerCase()
  const matches = EQUITIES.filter((item) => !disabledSymbols.has(item.symbol) &&
    (!market || item.market === String(market).toUpperCase()) &&
    (!exchange || item.exchange === String(exchange).toUpperCase()) &&
    (!query || `${item.symbol} ${item.name} ${item.sector}`.toLowerCase().includes(query)))
  const quotes = await Promise.all(matches.slice(0, 30).map((item) => getQuote(item.symbol)))
  return quotes.filter(Boolean)
}

export async function getMarketOverview() {
  const [indexQuotes, stocks] = await Promise.all([
    Promise.all(INDEXES.map((item) => getQuote(item.symbol))),
    searchStocks(),
  ])
  const availableIndexes = indexQuotes.filter(Boolean)
  const gainers = stocks.slice().sort((a, b) => b.changePercent - a.changePercent).slice(0, 5)
  const losers = stocks.slice().sort((a, b) => a.changePercent - b.changePercent).slice(0, 5)
  const sources = [...new Set([...stocks, ...availableIndexes].map((item) => item.source))]
  return {
    indexes: availableIndexes,
    markets: { IN: stocks.filter((item) => item.market === 'IN').length, US: stocks.filter((item) => item.market === 'US').length },
    gainers, losers, stocks, source: sources.length === 1 ? sources[0] : 'Mixed provider sources',
    updatedAt: new Date().toISOString(),
  }
}

export function getDataProviderStatus() {
  if (process.env.MARKET_DATA === 'demo') return { provider: 'Demo data', configured: false, mode: 'demo' }
  if (process.env.TWELVE_DATA_API_KEY) return { provider: 'Twelve Data', configured: true, mode: 'live with fallback' }
  return { provider: 'Yahoo Finance fallback', configured: false, mode: 'live with demo fallback' }
}

export { EQUITIES, INDEXES, periodSpec }
