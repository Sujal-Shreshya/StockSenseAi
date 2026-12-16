import 'dotenv/config'
import express from 'express'
import helmet from 'helmet'
import cors from 'cors'
import cookieParser from 'cookie-parser'
import rateLimit from 'express-rate-limit'
import mongoose from 'mongoose'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import jwt from 'jsonwebtoken'
import { Server } from 'socket.io'
import apiRouter from './routes/api.js'
import { startMarketStream, subscribeChart, unsubscribeChart, stopMarketStream } from './services/marketStreamService.js'
import User from './models/User.js'
import Watchlist from './models/Watchlist.js'
import SupportedSymbol from './models/SupportedSymbol.js'
import { getQuote, setSymbolEnabled, stockInfo } from './market.js'

const app = express()
const httpServer = createServer(app)
const port = Number(process.env.PORT || 5000)
const frontendOrigin = process.env.FRONTEND_URL || 'http://localhost:5173'
const root = fileURLToPath(new URL('../../', import.meta.url))
const dist = path.join(root, 'frontend', 'dist')
const io = new Server(httpServer, { cors: { origin: frontendOrigin, credentials: true }, path: '/socket.io' })

app.disable('x-powered-by')
app.use(helmet())
app.use(cors({ origin: frontendOrigin, credentials: true, methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE'] }))
app.use(express.json({ limit: '64kb' }))
app.use(cookieParser())
app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: true, legacyHeaders: false }))
app.use('/api', apiRouter)
app.use('/api', (_req, res) => res.status(404).json({ message: 'API endpoint not found.' }))
app.use(express.static(dist))
app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')))
app.use((error, _req, res, _next) => {
  console.error(error)
  if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large.' })
  if (error.name === 'MongoServerError' && error.code === 11000) return res.status(409).json({ message: 'That record already exists.' })
  const status = Number(error.status) || 500
  res.status(status).json({ message: status < 500 ? error.message : 'Something went wrong. Please try again.' })
})

const clients = new Map()
io.use(async (socket, next) => {
  try {
    const raw = socket.handshake.headers.cookie ?? ''
    const token = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith('stocksense_token='))?.split('=').slice(1).join('=')
    if (!token) return next(new Error('Authentication required'))
    const payload = jwt.verify(decodeURIComponent(token), process.env.JWT_SECRET || 'stocksense-local-development-secret-change-me')
    const user = await User.findById(payload.sub).select('_id status')
    if (!user || user.status !== 'active') return next(new Error('Session expired'))
    socket.userId = user._id.toString()
    next()
  } catch {
    next(new Error('Authentication required'))
  }
})

io.on('connection', (socket) => {
  clients.set(socket.id, new Set())
  socket.emit('market:connected', { pollingFallback: true })
  socket.on('market:subscribe', async (symbols = []) => {
    const selected = new Set((Array.isArray(symbols) ? symbols : []).map((symbol) => String(symbol).toUpperCase()).filter((symbol) => stockInfo(symbol)))
    const saved = await Watchlist.find({ user: socket.userId }).select('symbol').lean()
    saved.forEach((item) => selected.add(item.symbol))
    ;['NIFTY', 'SENSEX', 'SPX', 'IXIC'].forEach((symbol) => selected.add(symbol))
    clients.set(socket.id, selected)
  })
  socket.on('market:chart-subscribe', (rawSymbol) => {
    const symbol = String(rawSymbol ?? '').trim().toUpperCase()
    const info = stockInfo(symbol)
    const previous = socket.data.chartSymbol
    if (previous && previous !== symbol) socket.leave(`market:chart:${previous}`)
    if (!info || info.sector === 'Index') {
      socket.data.chartSymbol = null
      unsubscribeChart(socket.id)
      socket.emit('market:chart-status', { symbol, mode: 'unavailable', message: 'Live streaming is only available for supported equities.' })
      return
    }
    socket.data.chartSymbol = symbol
    socket.join(`market:chart:${symbol}`)
    socket.emit('market:chart-status', subscribeChart(socket.id, symbol))
  })
  socket.on('disconnect', () => {
    clients.delete(socket.id)
    unsubscribeChart(socket.id)
  })
})

let marketInterval
function startMarketUpdates() {
  if (marketInterval) clearInterval(marketInterval)
  marketInterval = setInterval(async () => {
    const symbols = [...new Set([...clients.values()].flatMap((items) => [...items]))]
    if (!symbols.length) return
    const values = await Promise.all(symbols.map(async (symbol) => [symbol, await getQuote(symbol)]))
    const quotes = Object.fromEntries(values.filter(([, quote]) => quote))
    for (const [socketId, selected] of clients) {
      const socket = io.sockets.sockets.get(socketId)
      if (socket) socket.emit('market:update', { quotes: Object.fromEntries([...selected].filter((symbol) => quotes[symbol]).map((symbol) => [symbol, quotes[symbol]])), updatedAt: new Date().toISOString() })
    }
  }, 20_000)
}

mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/stocksense')
  .then(async () => {
    const disabled = await SupportedSymbol.find({ enabled: false }).select('symbol').lean()
    disabled.forEach(({ symbol }) => setSymbolEnabled(symbol, false))
    httpServer.listen(port, () => {
      startMarketUpdates()
      startMarketStream(io)
      console.log(`StockSense API and web app listening on http://localhost:${port}`)
    })
  })
  .catch((error) => {
    console.error('Could not connect to MongoDB. Set MONGODB_URI in server/.env or start the included MongoDB replica set.')
    console.error(error.message)
    process.exit(1)
  })

process.on('SIGINT', async () => {
  stopMarketStream()
  await mongoose.disconnect()
  httpServer.close(() => process.exit(0))
})

