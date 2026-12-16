import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { body, param, query, validationResult } from 'express-validator'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { createHash, randomBytes } from 'node:crypto'
import User from '../models/User.js'
import Portfolio from '../models/Portfolio.js'
import Holding from '../models/Holding.js'
import Transaction from '../models/Transaction.js'
import Watchlist from '../models/Watchlist.js'
import AIAnalysis from '../models/AIAnalysis.js'
import News from '../models/News.js'
import SupportedSymbol from '../models/SupportedSymbol.js'
import { requireAdmin, requireAuth } from '../middleware/auth.js'
import { getDataProviderStatus, getHistory, getMarketOverview, getQuote, normalizeSymbol, searchStocks, setSymbolEnabled, stockInfo, supportedIndexes, supportedStocks } from '../market.js'
import { answerAssistant, compareStocks, generateAnalysis, generateMarketBrief, getAIProviderStatus, summarizeArticle } from '../services/aiService.js'
import { calculateIndicators } from '../services/technicalService.js'
import { getNews } from '../services/newsService.js'
import { createPortfolios, executeTrade, portfolioSnapshot, riskSnapshot, tradeHistory } from '../services/tradingService.js'

const router = Router()
const cookieName = 'stocksense_token'
const authLimit = rateLimit({ windowMs: 15 * 60_000, limit: 25, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Too many attempts. Please try again later.' } })
const aiLimit = rateLimit({ windowMs: 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false, message: { message: 'Please wait before requesting more AI analysis.' } })
const check = (req, res, next) => {
  const errors = validationResult(req)
  if (!errors.isEmpty()) return res.status(400).json({ message: errors.array()[0].msg })
  next()
}
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next)
const cookieOptions = () => ({ httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', path: '/', maxAge: 7 * 24 * 60 * 60 * 1000 })
const jwtSecret = () => process.env.JWT_SECRET || 'stocksense-local-development-secret-change-me'
const publicUser = (user) => ({ id: user._id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt })

router.get('/health', (_req, res) => {
  const ai = getAIProviderStatus()
  res.json({ status: 'ok', database: 'connected', market: getDataProviderStatus(), ai: ai.configured ? 'configured' : 'demo fallback', aiProvider: ai.provider, aiModel: ai.model })
})

router.post('/auth/register', authLimit,
  body('name').trim().isLength({ min: 2, max: 60 }).withMessage('Name must be between 2 and 60 characters.'),
  body('email').trim().isEmail().withMessage('Enter a valid email address.'),
  body('password').isLength({ min: 8, max: 72 }).withMessage('Password must be 8 to 72 characters.'), check,
  wrap(async (req, res) => {
    const email = req.body.email.toLowerCase()
    if (await User.exists({ email })) return res.status(409).json({ message: 'An account with that email already exists.' })
    const firstUser = await User.countDocuments() === 0
    const user = await User.create({
      name: req.body.name.trim(), email,
      passwordHash: await bcrypt.hash(req.body.password, 12),
      role: email === process.env.ADMIN_EMAIL || firstUser ? 'admin' : 'user',
    })
    await createPortfolios(user._id)
    await Watchlist.insertMany([
      { user: user._id, market: 'US', symbol: 'AAPL' },
      { user: user._id, market: 'US', symbol: 'NVDA' },
      { user: user._id, market: 'IN', symbol: 'RELIANCE' },
    ])
    res.cookie(cookieName, jwt.sign({ sub: user._id.toString() }, jwtSecret(), { expiresIn: '7d' }), cookieOptions())
    res.status(201).json(publicUser(user))
  }))

router.post('/auth/login', authLimit,
  body('email').trim().isEmail().withMessage('Enter a valid email address.'),
  body('password').isString().notEmpty().withMessage('Password is required.'), check,
  wrap(async (req, res) => {
    const user = await User.findOne({ email: req.body.email.toLowerCase() }).select('+passwordHash')
    if (!user || user.status !== 'active' || !await bcrypt.compare(req.body.password, user.passwordHash)) {
      return res.status(401).json({ message: 'Email or password is incorrect.' })
    }
    user.lastLoginAt = new Date()
    await user.save()
    res.cookie(cookieName, jwt.sign({ sub: user._id.toString() }, jwtSecret(), { expiresIn: '7d' }), cookieOptions())
    res.json(publicUser(user))
  }))

router.post('/auth/logout', (_req, res) => { res.clearCookie(cookieName, { ...cookieOptions(), maxAge: undefined }); res.json({ ok: true }) })
router.get('/auth/me', requireAuth, (req, res) => res.json(publicUser(req.user)))

router.post('/auth/forgot-password', authLimit,
  body('email').trim().isEmail().withMessage('Enter a valid email address.'), check,
  wrap(async (req, res) => {
    const user = await User.findOne({ email: req.body.email.toLowerCase() })
    const generic = { ok: true, message: 'If that account exists, reset instructions have been created.' }
    if (!user) return res.json(generic)
    const token = randomBytes(24).toString('hex')
    user.resetTokenHash = createHash('sha256').update(token).digest('hex')
    user.resetTokenExpiresAt = new Date(Date.now() + 15 * 60_000)
    await user.save()
    if (process.env.RESET_EMAIL_WEBHOOK) {
      // Email delivery is an optional deployment adapter; the token stays server-side otherwise.
      await fetch(process.env.RESET_EMAIL_WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: user.email, token, expiresInMinutes: 15 }) })
    }
    if (process.env.NODE_ENV !== 'production') return res.json({ ...generic, demoResetToken: token })
    res.json(generic)
  }))

router.post('/auth/reset-password', authLimit,
  body('token').isLength({ min: 20, max: 100 }).withMessage('Reset token is invalid.'),
  body('password').isLength({ min: 8, max: 72 }).withMessage('Password must be 8 to 72 characters.'), check,
  wrap(async (req, res) => {
    const hash = createHash('sha256').update(req.body.token).digest('hex')
    const user = await User.findOne({ resetTokenHash: hash, resetTokenExpiresAt: { $gt: new Date() } }).select('+resetTokenHash +resetTokenExpiresAt')
    if (!user) return res.status(400).json({ message: 'Reset token is invalid or expired.' })
    user.passwordHash = await bcrypt.hash(req.body.password, 12)
    user.resetTokenHash = undefined
    user.resetTokenExpiresAt = undefined
    await user.save()
    res.json({ ok: true, message: 'Password reset. You can now sign in.' })
  }))

router.get('/profile', requireAuth, (req, res) => res.json(publicUser(req.user)))
router.patch('/profile', requireAuth,
  body('name').optional().trim().isLength({ min: 2, max: 60 }).withMessage('Name must be between 2 and 60 characters.'), check,
  wrap(async (req, res) => {
    if (req.body.name) req.user.name = req.body.name
    await req.user.save()
    res.json(publicUser(req.user))
  }))
router.put('/auth/password', requireAuth,
  body('currentPassword').isString().notEmpty().withMessage('Current password is required.'),
  body('newPassword').isLength({ min: 8, max: 72 }).withMessage('New password must be 8 to 72 characters.'), check,
  wrap(async (req, res) => {
    const user = await User.findById(req.user._id).select('+passwordHash')
    if (!await bcrypt.compare(req.body.currentPassword, user.passwordHash)) return res.status(400).json({ message: 'Current password is incorrect.' })
    user.passwordHash = await bcrypt.hash(req.body.newPassword, 12)
    await user.save()
    res.json({ ok: true })
  }))

router.get('/market/overview', requireAuth, wrap(async (req, res) => {
  const overview = await getMarketOverview()
  const market = String(req.query.market ?? '').toUpperCase()
  if (market === 'IN' || market === 'US') {
    overview.stocks = overview.stocks.filter((stock) => stock.market === market)
    overview.gainers = overview.stocks.slice().sort((a, b) => b.changePercent - a.changePercent).slice(0, 5)
    overview.losers = overview.stocks.slice().sort((a, b) => a.changePercent - b.changePercent).slice(0, 5)
    overview.indexes = overview.indexes.filter((index) => index.market === market)
  }
  res.json(overview)
}))
router.get('/market/search', requireAuth,
  query('q').optional().isLength({ max: 80 }).withMessage('Search text is too long.'), check,
  wrap(async (req, res) => {
    const stocks = await searchStocks({ q: req.query.q, market: req.query.market, exchange: req.query.exchange })
    const page = Math.max(1, Number(req.query.page) || 1), limit = Math.min(30, Math.max(1, Number(req.query.limit) || 30))
    res.json({ items: stocks.slice((page - 1) * limit, page * limit), page, limit, total: stocks.length })
  }))
router.get('/market/quote/:symbol', requireAuth,
  param('symbol').isLength({ min: 1, max: 20 }).withMessage('Ticker is invalid.'), check,
  wrap(async (req, res) => {
    const quote = await getQuote(normalizeSymbol(req.params.symbol))
    if (!quote) return res.status(404).json({ message: 'Ticker is not supported in this project market.' })
    res.json(quote)
  }))
router.get('/market/history/:symbol', requireAuth,
  param('symbol').isLength({ min: 1, max: 20 }).withMessage('Ticker is invalid.'),
  query('period').optional().isIn(['1D', '1W', '1M', '3M', '6M', '1Y', '5Y']).withMessage('Choose a supported chart range.'),
  query('interval').optional().isIn(['15m']).withMessage('Choose a supported candle interval.'), check,
  wrap(async (req, res) => {
    const symbol = normalizeSymbol(req.params.symbol)
    const history = await getHistory(symbol, req.query.period ?? '3M', req.query.interval ?? 'default')
    if (!history) return res.status(404).json({ message: 'Ticker is not supported in this project market.' })
    res.json({ symbol, period: req.query.period ?? '3M', ...history })
  }))
router.get('/market/indicators/:symbol', requireAuth, wrap(async (req, res) => {
  const info = stockInfo(normalizeSymbol(req.params.symbol))
  if (!info || info.sector === 'Index') return res.status(404).json({ message: 'Stock is not supported.' })
  const quote = await getQuote(info.symbol)
  const history = await getHistory(info.symbol, '3M')
  const indicators = calculateIndicators({ ...quote, candles: history.candles, historySource: history.source })
  res.json(indicators)
}))

router.post('/ai/analyze', requireAuth, aiLimit,
  body('symbol').isString().isLength({ min: 1, max: 20 }).withMessage('Select a stock to analyze.'), check,
  wrap(async (req, res) => {
    const result = await generateAnalysis(req.user._id, normalizeSymbol(req.body.symbol))
    if (!result) return res.status(404).json({ message: 'Stock is not supported.' })
    res.json(result)
  }))
router.post('/ai/market-brief', requireAuth, aiLimit, wrap(async (req, res) => res.json(await generateMarketBrief(req.user._id))))
router.post('/ai/chat', requireAuth, aiLimit,
  body('symbol').isString().isLength({ min: 1, max: 20 }).withMessage('Choose a stock for this conversation.'),
  body('message').trim().isLength({ min: 2, max: 1000 }).withMessage('Question must be 2 to 1,000 characters.'), check,
  wrap(async (req, res) => {
    const history = Array.isArray(req.body.history) ? req.body.history.slice(-8).map((item) => ({ role: item.role === 'assistant' ? 'assistant' : 'user', text: String(item.text ?? '').slice(0, 1000) })) : []
    const result = await answerAssistant(req.user._id, { symbol: normalizeSymbol(req.body.symbol), message: req.body.message, history })
    if (!result) return res.status(404).json({ message: 'Stock is not supported.' })
    res.json(result)
  }))
router.post('/ai/compare', requireAuth, aiLimit,
  body('symbols').isArray({ min: 2, max: 4 }).withMessage('Compare between two and four stocks.'), check,
  wrap(async (req, res) => {
    const symbols = [...new Set(req.body.symbols.map(normalizeSymbol))]
    const result = await compareStocks(req.user._id, symbols)
    if (!result) return res.status(400).json({ message: 'One or more comparison tickers are unsupported.' })
    res.json(result)
  }))
router.get('/ai/history', requireAuth, wrap(async (req, res) => {
  const items = await AIAnalysis.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(20).lean()
  res.json(items)
}))

router.get('/watchlist', requireAuth, wrap(async (req, res) => {
  const items = await Watchlist.find({ user: req.user._id }).sort({ market: 1, createdAt: -1 }).lean()
  const withQuotes = await Promise.all(items.map(async (item) => ({ ...item, id: item._id, quote: await getQuote(item.symbol) })))
  res.json(withQuotes)
}))
router.post('/watchlist', requireAuth,
  body('symbol').isString().isLength({ min: 1, max: 20 }).withMessage('Ticker is invalid.'), check,
  wrap(async (req, res) => {
    const symbol = normalizeSymbol(req.body.symbol), info = stockInfo(symbol)
    if (!info || info.sector === 'Index') return res.status(400).json({ message: 'Choose a supported stock.' })
    const item = await Watchlist.findOneAndUpdate(
      { user: req.user._id, symbol }, { $setOnInsert: { user: req.user._id, market: info.market, symbol } },
      { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
    )
    res.status(201).json({ id: item._id, symbol, market: info.market })
  }))
router.delete('/watchlist/:id', requireAuth,
  param('id').isMongoId().withMessage('Watchlist entry is invalid.'), check,
  wrap(async (req, res) => {
    const deleted = await Watchlist.findOneAndDelete({ _id: req.params.id, user: req.user._id })
    if (!deleted) return res.status(404).json({ message: 'Watchlist entry not found.' })
    res.json({ ok: true })
  }))

router.get('/trading/accounts', requireAuth, wrap(async (req, res) => res.json(await portfolioSnapshot(req.user._id))))
router.post('/trading/buy', requireAuth,
  body('symbol').isString().isLength({ min: 1, max: 20 }).withMessage('Ticker is invalid.'),
  body('shares').isFloat({ gt: 0, max: 1_000_000 }).withMessage('Quantity must be a positive number up to 1,000,000.'), check,
  wrap(async (req, res) => res.status(201).json(await executeTrade(req.user._id, req.body.symbol, 'BUY', Number(req.body.shares)))))
router.post('/trading/sell', requireAuth,
  body('symbol').isString().isLength({ min: 1, max: 20 }).withMessage('Ticker is invalid.'),
  body('shares').isFloat({ gt: 0, max: 1_000_000 }).withMessage('Quantity must be a positive number up to 1,000,000.'), check,
  wrap(async (req, res) => res.status(201).json(await executeTrade(req.user._id, req.body.symbol, 'SELL', Number(req.body.shares)))))
router.get('/trading/history', requireAuth, wrap(async (req, res) => res.json(await tradeHistory(req.user._id, req.query.market))))

router.get('/portfolio', requireAuth, wrap(async (req, res) => {
  const market = String(req.query.market ?? '').toUpperCase()
  if (market && !['IN', 'US'].includes(market)) return res.status(400).json({ message: 'Market must be IN or US.' })
  res.json(await portfolioSnapshot(req.user._id, market || undefined))
}))
router.get('/portfolio/performance', requireAuth, wrap(async (req, res) => {
  const market = String(req.query.market ?? 'US').toUpperCase()
  if (!['IN', 'US'].includes(market)) return res.status(400).json({ message: 'Market must be IN or US.' })
  const snapshot = await portfolioSnapshot(req.user._id, market)
  res.json({ market, currency: snapshot?.currency, points: snapshot?.performance ?? [] })
}))
router.get('/risk/portfolio', requireAuth, wrap(async (req, res) => res.json(await riskSnapshot(req.user._id))))

router.get('/news', requireAuth, wrap(async (req, res) => {
  const symbol = req.query.symbol ? normalizeSymbol(req.query.symbol) : ''
  const market = ['IN', 'US'].includes(String(req.query.market).toUpperCase()) ? String(req.query.market).toUpperCase() : ''
  res.json(await getNews({ symbol, market }))
}))
router.post('/news/summarize', requireAuth, aiLimit,
  body('article').isObject().withMessage('Select a news article first.'), check,
  wrap(async (req, res) => {
    const articleUrl = String(req.body.article.url ?? '')
    const article = await News.findOne({ url: articleUrl }).lean()
    if (!article) return res.status(404).json({ message: 'Article is no longer available from the news provider. Refresh the feed and try again.' })
    res.json(await summarizeArticle(req.user._id, article))
  }))

router.get('/admin/users', requireAuth, requireAdmin, wrap(async (_req, res) => {
  const users = await User.find().select('name email role status createdAt lastLoginAt').sort({ createdAt: -1 }).limit(200).lean()
  res.json(users)
}))
router.patch('/admin/users/:id', requireAuth, requireAdmin,
  param('id').isMongoId().withMessage('User is invalid.'),
  body('status').optional().isIn(['active', 'disabled']).withMessage('Status is invalid.'),
  body('role').optional().isIn(['admin', 'user']).withMessage('Role is invalid.'), check,
  wrap(async (req, res) => {
    if (String(req.user._id) === req.params.id) return res.status(400).json({ message: 'You cannot change your own role or status.' })
    const user = await User.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after' }).select('name email role status createdAt')
    if (!user) return res.status(404).json({ message: 'User not found.' })
    res.json(user)
  }))
router.get('/admin/statistics', requireAuth, requireAdmin, wrap(async (_req, res) => {
  const [users, transactions, stocks] = await Promise.all([User.countDocuments(), Transaction.countDocuments(), Promise.resolve(supportedStocks.length)])
  const ai = getAIProviderStatus()
  res.json({ users, transactions, supportedStocks: stocks, supportedIndexes: supportedIndexes.length, database: 'connected', marketProvider: getDataProviderStatus(), ai: ai.configured ? 'configured' : 'demo fallback', aiProvider: ai.provider, aiModel: ai.model })
}))
router.get('/admin/symbols', requireAuth, requireAdmin, wrap(async (_req, res) => {
  const overrides = await SupportedSymbol.find().lean()
  const state = new Map(overrides.map((item) => [item.symbol, item.enabled]))
  res.json(supportedStocks.map((item) => ({ symbol: item.symbol, name: item.name, market: item.market, exchange: item.exchange, sector: item.sector, enabled: state.get(item.symbol) ?? true })))
}))
router.patch('/admin/symbols/:symbol', requireAuth, requireAdmin,
  param('symbol').isLength({ min: 1, max: 20 }).withMessage('Ticker is invalid.'),
  body('enabled').isBoolean().withMessage('Enabled must be true or false.'), check,
  wrap(async (req, res) => {
    const symbol = normalizeSymbol(req.params.symbol)
    if (!supportedStocks.some((item) => item.symbol === symbol)) return res.status(404).json({ message: 'Ticker is not in the supported-symbol catalog.' })
    const enabled = req.body.enabled === true || req.body.enabled === 'true'
    if (!enabled) {
      const [hasHoldings, hasWatchlist] = await Promise.all([Holding.exists({ symbol }), Watchlist.exists({ symbol })])
      if (hasHoldings || hasWatchlist) return res.status(409).json({ message: 'Remove this ticker from all watchlists and close paper holdings before disabling it.' })
    }
    const item = await SupportedSymbol.findOneAndUpdate({ symbol }, { $set: { symbol, enabled, updatedBy: req.user._id } }, { upsert: true, returnDocument: 'after' })
    setSymbolEnabled(symbol, enabled)
    res.json({ symbol: item.symbol, enabled: item.enabled })
  }))

export default router
