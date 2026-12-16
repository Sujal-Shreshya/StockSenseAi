import WebSocket from 'ws'
import { stockInfo } from '../market.js'

const chartRoom = (symbol) => `market:chart:${symbol}`
const identity = (symbol, exchange) => `${String(exchange ?? '').trim().toUpperCase()}|${String(symbol ?? '').trim().toUpperCase()}`

let ioServer
let upstream
let state = 'not-configured'
let providerIssue = ''
let reconnectTimer
let heartbeatTimer
let retryMs = 5_000
const requestedByClient = new Map()
const sentSymbols = new Map()
const providerToApp = new Map()
const confirmedSymbols = new Set()
const rejectedSymbols = new Map()

function streamLimit() {
  const value = Number.parseInt(process.env.TWELVE_DATA_STREAM_MAX_SYMBOLS ?? '8', 10)
  return Number.isFinite(value) ? Math.max(1, Math.min(100, value)) : 8
}

function streamConfigured() {
  return process.env.MARKET_DATA !== 'demo' && Boolean(process.env.TWELVE_DATA_API_KEY)
}

function limitedSymbols() {
  const unique = [...new Set(requestedByClient.values())]
  return unique.slice(0, streamLimit()).map((symbol) => [symbol, stockInfo(symbol)]).filter(([, info]) => info && info.sector !== 'Index')
}

function statusFor(symbol) {
  const info = stockInfo(symbol)
  if (!info || info.sector === 'Index') return { symbol, mode: 'unavailable', message: 'Live streaming is only enabled for supported equities.' }
  if (process.env.MARKET_DATA === 'demo') return { symbol, mode: 'unavailable', message: 'MARKET_DATA=demo is enabled. Set MARKET_DATA=live to use a provider stream.' }
  if (!streamConfigured()) return { symbol, mode: 'unavailable', message: 'Add a Twelve Data API key to server/.env and use a plan with access to this symbol’s real-time stream.' }
  if (state === 'provider-error') return { symbol, mode: 'unavailable', message: providerIssue || 'Twelve Data rejected the stream connection. Check the API key and real-time plan access.' }
  const selected = limitedSymbols().some(([selectedSymbol]) => selectedSymbol === symbol)
  if (!selected) return { symbol, mode: 'capacity', message: `The configured stream limit is ${streamLimit()} symbols. This stock will use historical data until a slot is available.` }
  if (state !== 'connected') return { symbol, mode: 'connecting', message: state === 'connecting' ? 'Connecting to Twelve Data real-time stream…' : 'Reconnecting to Twelve Data real-time stream…' }
  if (rejectedSymbols.has(symbol)) return { symbol, mode: 'unavailable', message: rejectedSymbols.get(symbol) }
  if (confirmedSymbols.has(symbol)) return { symbol, mode: 'live', source: 'Twelve Data · real-time stream' }
  return { symbol, mode: 'connecting', message: 'Waiting for Twelve Data to confirm this subscription…' }
}

function emitStatus(symbol) {
  if (ioServer && symbol) ioServer.to(chartRoom(symbol)).emit('market:chart-status', statusFor(symbol))
}

function emitAllStatuses() {
  for (const symbol of new Set(requestedByClient.values())) emitStatus(symbol)
}

function send(payload) {
  if (upstream?.readyState === WebSocket.OPEN) upstream.send(JSON.stringify(payload))
}

function subscription(symbol) {
  const info = stockInfo(symbol)
  return info ? { symbol: info.providerSymbol ?? info.symbol, exchange: info.exchange } : null
}

function rebuildProviderMap() {
  providerToApp.clear()
  for (const [symbol, provider] of sentSymbols) {
    providerToApp.set(identity(provider.symbol, provider.exchange), symbol)
  }
}

function resolveAppSymbol(providerSymbol, exchange) {
  const key = identity(providerSymbol, exchange)
  const exact = providerToApp.get(key)
  if (exact) return exact
  const providerTicker = String(providerSymbol ?? '').trim().toUpperCase()
  const matches = [...sentSymbols].filter(([, provider]) => String(provider.symbol).trim().toUpperCase() === providerTicker)
  return matches.length === 1 ? matches[0][0] : null
}

function syncSubscriptions() {
  if (!streamConfigured()) {
    state = 'not-configured'
    emitAllStatuses()
    return
  }
  if (upstream?.readyState !== WebSocket.OPEN) {
    connect()
    emitAllStatuses()
    return
  }

  const wanted = new Map(limitedSymbols().map(([symbol]) => [symbol, subscription(symbol)]))
  const removed = [...sentSymbols.keys()].filter((symbol) => !wanted.has(symbol))
  const added = [...wanted.keys()].filter((symbol) => !sentSymbols.has(symbol))
  if (removed.length) {
    send({ action: 'unsubscribe', params: { symbols: removed.map((symbol) => sentSymbols.get(symbol)) } })
    removed.forEach((symbol) => {
      sentSymbols.delete(symbol)
      confirmedSymbols.delete(symbol)
      rejectedSymbols.delete(symbol)
    })
  }
  if (added.length) {
    for (const symbol of added) sentSymbols.set(symbol, wanted.get(symbol))
    rebuildProviderMap()
    send({ action: 'subscribe', params: { symbols: added.map((symbol) => wanted.get(symbol)) } })
  } else if (removed.length) {
    rebuildProviderMap()
  }
  emitAllStatuses()
}

function handleSubscribeStatus(message) {
  for (const item of message.success ?? []) {
    const symbol = resolveAppSymbol(item.symbol, item.exchange)
    if (symbol) {
      confirmedSymbols.add(symbol)
      rejectedSymbols.delete(symbol)
    }
  }
  for (const item of message.fails ?? []) {
    const symbol = resolveAppSymbol(item.symbol, item.exchange)
    if (symbol) {
      confirmedSymbols.delete(symbol)
      rejectedSymbols.set(symbol, 'Twelve Data did not approve this symbol for streaming. Check exchange coverage and your plan; historical data remains available.')
    }
  }
  emitAllStatuses()
}

function handleMessage(raw) {
  let message
  try { message = JSON.parse(raw.toString()) } catch { return }
  if (message.event === 'error') {
    state = 'provider-error'
    providerIssue = 'Twelve Data rejected the stream request. Check the API key, WebSocket allowance, and exchange access.'
    emitAllStatuses()
    upstream?.close()
    return
  }
  if (message.event === 'subscribe-status') return handleSubscribeStatus(message)
  if (message.event !== 'price') return
  const symbol = resolveAppSymbol(message.symbol, message.exchange)
  const price = Number(message.price)
  const timestamp = Number(message.timestamp)
  if (!symbol || !Number.isFinite(price) || price <= 0 || !Number.isFinite(timestamp)) return
  ioServer?.to(chartRoom(symbol)).emit('market:tick', {
    symbol, price, timestamp, dayVolume: Number.isFinite(Number(message.day_volume)) ? Number(message.day_volume) : null,
    exchange: message.exchange, currency: message.currency, source: 'Twelve Data · real-time stream',
  })
}

function scheduleReconnect() {
  if (reconnectTimer || !streamConfigured() || state === 'provider-error') return
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null
    connect()
  }, retryMs)
  retryMs = Math.min(retryMs * 2, 30_000)
}

function connect() {
  if (!streamConfigured() || upstream?.readyState === WebSocket.OPEN || upstream?.readyState === WebSocket.CONNECTING) return
  state = 'connecting'
  emitAllStatuses()
  const endpoint = new URL('wss://ws.twelvedata.com/v1/quotes/price')
  endpoint.searchParams.set('apikey', process.env.TWELVE_DATA_API_KEY)
  const connection = new WebSocket(endpoint)
  upstream = connection
  connection.on('open', () => {
    if (upstream !== connection) return
    state = 'connected'
    providerIssue = ''
    retryMs = 5_000
    heartbeatTimer = setInterval(() => send({ action: 'heartbeat' }), 10_000)
    syncSubscriptions()
  })
  connection.on('message', handleMessage)
  connection.on('error', () => {
    if (upstream !== connection) return
    state = 'disconnected'
    emitAllStatuses()
  })
  connection.on('close', () => {
    if (upstream !== connection) return
    upstream = null
    if (heartbeatTimer) clearInterval(heartbeatTimer)
    heartbeatTimer = null
    sentSymbols.clear()
    providerToApp.clear()
    confirmedSymbols.clear()
    state = 'disconnected'
    emitAllStatuses()
    scheduleReconnect()
  })
}

export function startMarketStream(io) {
  ioServer = io
  providerIssue = ''
  if (!streamConfigured()) {
    state = 'not-configured'
    return
  }
  connect()
}

export function subscribeChart(clientId, rawSymbol) {
  const symbol = String(rawSymbol ?? '').trim().toUpperCase()
  const info = stockInfo(symbol)
  if (info && info.sector !== 'Index') requestedByClient.set(clientId, symbol)
  else requestedByClient.delete(clientId)
  syncSubscriptions()
  return symbol ? statusFor(symbol) : null
}

export function unsubscribeChart(clientId) {
  requestedByClient.delete(clientId)
  syncSubscriptions()
}

export function stopMarketStream() {
  if (reconnectTimer) clearTimeout(reconnectTimer)
  if (heartbeatTimer) clearInterval(heartbeatTimer)
  reconnectTimer = null
  heartbeatTimer = null
  requestedByClient.clear()
  sentSymbols.clear()
  confirmedSymbols.clear()
  rejectedSymbols.clear()
  if (upstream) {
    const connection = upstream
    upstream = null
    connection.close()
  }
}
