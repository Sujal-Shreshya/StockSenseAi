import mongoose from 'mongoose'
import Portfolio from '../models/Portfolio.js'
import Holding from '../models/Holding.js'
import Transaction from '../models/Transaction.js'
import { getQuote, stockInfo } from '../market.js'
import { calculateBuy, calculateSell, validateQuantity } from './tradingRules.js'

const settings = {
  IN: { currency: 'INR', startingCash: 1_000_000 },
  US: { currency: 'USD', startingCash: 100_000 },
}

export async function createPortfolios(userId) {
  await Portfolio.bulkWrite(Object.entries(settings).map(([market, config]) => ({
    updateOne: {
      filter: { user: userId, market },
      update: { $setOnInsert: { user: userId, market, ...config, cash: config.startingCash } },
      upsert: true,
    },
  })))
}

export async function getAccounts(userId) {
  await createPortfolios(userId)
  return Portfolio.find({ user: userId }).sort({ market: 1 }).lean()
}

async function executeTradeWithinTransaction(userId, symbol, side, shares, session) {
  const info = stockInfo(symbol)
  if (!info || info.sector === 'Index') throw Object.assign(new Error('Choose a supported stock, not an index.'), { status: 400 })
  const price = await getQuote(info.symbol)
  if (!price) throw Object.assign(new Error('A market quote is unavailable for this ticker.'), { status: 503 })
  const portfolio = await Portfolio.findOne({ user: userId, market: info.market }).session(session)
  if (!portfolio) throw Object.assign(new Error('Trading account is not ready.'), { status: 503 })
  const holding = await Holding.findOne({ portfolio: portfolio._id, symbol: info.symbol }).session(session)
  let total = 0
  let realizedPnl = 0

  if (side === 'BUY') {
    const calculation = calculateBuy({ cash: portfolio.cash, price: price.price, shares, existingShares: holding?.shares ?? 0, averagePrice: holding?.averagePrice ?? 0 })
    total = calculation.total
    portfolio.cash = calculation.cashAfter
    if (holding) {
      holding.averagePrice = calculation.averagePriceAfter
      holding.shares = calculation.sharesAfter
      await holding.save({ session })
    } else {
      await Holding.create([{
        user: userId, portfolio: portfolio._id, market: info.market, symbol: info.symbol,
        companyName: info.name, shares, averagePrice: price.price,
      }], { session })
    }
  } else {
    if (!holding) throw Object.assign(new Error('You cannot sell more shares than your virtual holdings.'), { status: 400 })
    const calculation = calculateSell({ cash: portfolio.cash, price: price.price, shares, heldShares: holding.shares, averagePrice: holding.averagePrice })
    total = calculation.total
    realizedPnl = calculation.realizedPnl
    portfolio.cash = calculation.cashAfter
    portfolio.realizedPnl += realizedPnl
    const remainder = calculation.sharesAfter
    if (remainder <= 0.000001) await Holding.deleteOne({ _id: holding._id }).session(session)
    else { holding.shares = remainder; await holding.save({ session }) }
  }

  await portfolio.save({ session })
  const [transaction] = await Transaction.create([{
    user: userId, portfolio: portfolio._id, market: info.market, currency: info.currency,
    symbol: info.symbol, companyName: info.name, side, shares, price: price.price,
    total, realizedPnl,
  }], { session })
  return { transaction, currency: info.currency, market: info.market, quoteSource: price.source }
}

export async function executeTrade(userId, symbol, side, shares) {
  const clean = String(symbol).trim().toUpperCase()
  validateQuantity(shares)
  await createPortfolios(userId)
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await executeTradeWithinTransaction(userId, clean, side, shares, session)
    })
    return result
  } catch (error) {
    if (error.status) throw error
    if (/Transaction numbers are only allowed|does not support transactions/i.test(error.message)) {
      throw Object.assign(new Error('Paper trading requires MongoDB Atlas or a replica-set MongoDB instance. Start the included Docker MongoDB replica set.'), { status: 503 })
    }
    throw error
  } finally {
    await session.endSession()
  }
}

export async function portfolioSnapshot(userId, market) {
  const filter = market ? { user: userId, market } : { user: userId }
  const portfolios = await Portfolio.find(filter).sort({ market: 1 })
  const result = []
  for (const portfolio of portfolios) {
    const holdings = await Holding.find({ portfolio: portfolio._id }).lean()
    const marked = await Promise.all(holdings.map(async (holding) => {
      const quote = await getQuote(holding.symbol)
      if (!quote) return null
      const invested = holding.shares * holding.averagePrice
      const value = holding.shares * quote.price
      return {
        ...holding, price: quote.price, changePercent: quote.changePercent,
        invested, value, unrealizedPnl: value - invested,
        unrealizedPercent: invested ? (value / invested - 1) * 100 : 0,
        source: quote.source,
      }
    }))
    const visible = marked.filter(Boolean)
    const marketValue = visible.reduce((sum, holding) => sum + holding.value, 0)
    const equity = portfolio.cash + marketValue
    const totalReturn = equity - portfolio.startingCash
    const snapshot = { at: new Date(), value: equity }
    const latest = portfolio.performance.at(-1)
    if (!latest || Date.now() - latest.at.getTime() > 5 * 60_000) {
      portfolio.performance.push(snapshot)
      if (portfolio.performance.length > 2000) portfolio.performance = portfolio.performance.slice(-2000)
      await portfolio.save()
    }
    result.push({
      id: portfolio._id, market: portfolio.market, currency: portfolio.currency,
      cash: portfolio.cash, startingCash: portfolio.startingCash, marketValue,
      totalValue: equity, realizedPnl: portfolio.realizedPnl,
      unrealizedPnl: visible.reduce((sum, holding) => sum + holding.unrealizedPnl, 0),
      totalReturn, returnPercent: portfolio.startingCash ? totalReturn / portfolio.startingCash * 100 : 0,
      holdings: visible, performance: portfolio.performance,
    })
  }
  return market ? result[0] ?? null : result
}

export async function tradeHistory(userId, market = '') {
  const filter = { user: userId, ...(market ? { market } : {}) }
  return Transaction.find(filter).sort({ createdAt: -1 }).limit(100).lean()
}

export async function riskSnapshot(userId) {
  const accounts = await portfolioSnapshot(userId)
  const holdings = accounts.flatMap((account) => account.holdings.map((holding) => ({ ...holding, market: account.market, currency: account.currency })))
  const sectors = []
  const concentrations = []
  let maxHhi = 0, maxDrawdown = 0
  for (const account of accounts) {
    const accountSectors = new Map()
    for (const holding of account.holdings) {
      const info = stockInfo(holding.symbol)
      const sector = info?.sector ?? 'Other'
      accountSectors.set(sector, (accountSectors.get(sector) ?? 0) + holding.value)
      concentrations.push({ symbol: holding.symbol, market: account.market, currency: account.currency, value: holding.value,
        sector, weight: account.marketValue ? holding.value / account.marketValue * 100 : 0 })
    }
    for (const [sector, value] of accountSectors) sectors.push({ sector, market: account.market, currency: account.currency, value, weight: account.marketValue ? value / account.marketValue * 100 : 0 })
    const hhi = account.holdings.reduce((sum, holding) => sum + (account.marketValue ? holding.value / account.marketValue : 0) ** 2, 0)
    maxHhi = Math.max(maxHhi, hhi)
    let peak = 0
    for (const point of account.performance) {
      peak = Math.max(peak, point.value)
      if (peak) maxDrawdown = Math.max(maxDrawdown, (peak - point.value) / peak * 100)
    }
  }
  sectors.sort((a, b) => b.weight - a.weight)
  concentrations.sort((a, b) => b.weight - a.weight)
  return {
    accounts, sectors, holdings: concentrations, topHolding: concentrations[0] ?? null,
    concentrationIndex: +maxHhi.toFixed(4), diversification: holdings.length < 2 ? 'Concentrated' : maxHhi > 0.36 ? 'Concentrated' : maxHhi > 0.2 ? 'Moderate' : 'Spread across holdings',
    maxDrawdown: +maxDrawdown.toFixed(2), methodology: 'Sector weights use holding market value divided by the corresponding INR or USD account equity; the two currencies are analyzed separately. Concentration uses the Herfindahl index. Maximum drawdown uses recorded five-minute portfolio snapshots; it is descriptive and becomes more useful as history accumulates.',
  }
}

export { settings }
