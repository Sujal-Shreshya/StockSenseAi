import { getStock } from '../market.js'

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1)
const stdDev = (values) => {
  const average = mean(values)
  return Math.sqrt(mean(values.map((value) => (value - average) ** 2)))
}

function emaSeries(values, period) {
  const factor = 2 / (period + 1)
  const result = []
  values.forEach((value, index) => result.push(index === 0 ? value : value * factor + result[index - 1] * (1 - factor)))
  return result
}

function rsi(values, period = 14) {
  const changes = values.slice(1).map((value, index) => value - values[index]).slice(-period)
  if (!changes.length) return null
  const gains = changes.map((move) => Math.max(move, 0))
  const losses = changes.map((move) => Math.max(-move, 0))
  const avgGain = mean(gains), avgLoss = mean(losses)
  if (avgLoss === 0) return 100
  return 100 - 100 / (1 + avgGain / avgLoss)
}

export function calculateIndicators(stock) {
  const candles = stock?.candles ?? []
  const closes = candles.map((candle) => candle.close).filter(Number.isFinite)
  const volumes = candles.map((candle) => Number(candle.volume ?? 0)).filter(Number.isFinite)
  if (closes.length < 5) throw new Error('Not enough historical data to calculate indicators.')

  const fastEma = emaSeries(closes, 12)
  const slowEma = emaSeries(closes, 26)
  const macdLine = fastEma.map((value, index) => value - slowEma[index])
  const macdSignal = emaSeries(macdLine, 9)
  const window20 = closes.slice(-20)
  const standardDeviation = stdDev(window20)
  const avgVolume = mean(volumes.slice(-20))
  const returns = closes.slice(1).map((value, index) => (value / closes[index] - 1) * 100)
  const annualizedVolatility = stdDev(returns.slice(-20)) * Math.sqrt(252)
  const recent = candles.slice(-20)
  const support = Math.min(...recent.map((candle) => candle.low))
  const resistance = Math.max(...recent.map((candle) => candle.high))
  const price = closes.at(-1)
  const rsiValue = rsi(closes)
  const sma20 = mean(window20)
  const sma50 = mean(closes.slice(-50))
  const bollinger = { upper: sma20 + 2 * standardDeviation, middle: sma20, lower: sma20 - 2 * standardDeviation }
  const macd = macdLine.at(-1)
  const signal = macdSignal.at(-1)

  return {
    symbol: stock.symbol, market: stock.market, currency: stock.currency, price,
    rsi: rsiValue == null ? null : +rsiValue.toFixed(2),
    sma20: +sma20.toFixed(2), sma50: +sma50.toFixed(2),
    ema12: +fastEma.at(-1).toFixed(2), ema26: +slowEma.at(-1).toFixed(2),
    macd: { line: +macd.toFixed(4), signal: +signal.toFixed(4), histogram: +(macd - signal).toFixed(4) },
    bollinger: { upper: +bollinger.upper.toFixed(2), middle: +bollinger.middle.toFixed(2), lower: +bollinger.lower.toFixed(2) },
    averageVolume20: Math.round(avgVolume), volatilityAnnualized: +annualizedVolatility.toFixed(2),
    support: +support.toFixed(2), resistance: +resistance.toFixed(2),
    changePercent: +Number(stock.changePercent ?? 0).toFixed(2),
    sampleSize: candles.length, historySource: stock.historySource ?? stock.source,
    isDemo: Boolean(stock.isDemo), updatedAt: stock.updatedAt,
  }
}

export function explainIndicators(stock, indicators) {
  let score = 0
  const positiveFactors = []
  const cautionFactors = []
  if (indicators.price > indicators.sma20) {
    score += 1
    positiveFactors.push('Latest price is above its 20-session average.')
  } else {
    score -= 1
    cautionFactors.push('Latest price is below its 20-session average.')
  }
  if (indicators.ema12 > indicators.ema26) {
    score += 1
    positiveFactors.push('The 12-session EMA is above the 26-session EMA.')
  } else {
    score -= 1
    cautionFactors.push('The 12-session EMA is below the 26-session EMA.')
  }
  if (indicators.macd.histogram > 0) {
    score += 1
    positiveFactors.push('MACD histogram is positive for this sample.')
  } else {
    score -= 1
    cautionFactors.push('MACD histogram is negative for this sample.')
  }
  if (indicators.rsi !== null && indicators.rsi < 35) positiveFactors.push('RSI is below 35; recent selling may be stretched.')
  else if (indicators.rsi !== null && indicators.rsi > 70) cautionFactors.push('RSI is above 70; recent buying may be stretched.')
  else positiveFactors.push('RSI is between the common 35 and 70 reference levels.')

  const signal = score >= 2 ? 'Bullish' : score <= -2 ? 'Bearish' : 'Neutral'
  const risk = indicators.volatilityAnnualized > 45 ? 'High volatility' : indicators.volatilityAnnualized > 25 ? 'Moderate volatility' : 'Lower volatility'
  const evidence = signal === 'Bearish' ? cautionFactors : positiveFactors
  const explanation = `${stock.symbol} has a ${signal.toLowerCase()} technical snapshot. ${evidence.slice(0, 2).join(' ') || 'The available indicators are mixed.'}`
  return {
    symbol: stock.symbol, companyName: stock.name, market: stock.market, currency: stock.currency,
    signal, risk, alignment: `${Math.abs(score)} of 3 trend checks aligned`, explanation,
    positiveFactors, cautionFactors, indicators,
    summary: `${stock.name} is at ${stock.currency} ${Number(indicators.price).toLocaleString('en-US', { maximumFractionDigits: 2 })}, ${stock.changePercent >= 0 ? 'up' : 'down'} ${Math.abs(stock.changePercent).toFixed(2)}% for the latest provider session. ${risk} is based on annualized historical return variation from the selected sample.`,
    limitation: stock.isDemo ? 'Demo market data is shown. This analysis is not based on live prices.' : 'This is a historical technical snapshot. It is informational, not a prediction or personalized investment advice.',
    source: stock.source, historySource: stock.historySource, updatedAt: stock.updatedAt,
  }
}

export async function analyzeSymbol(symbol) {
  const stock = await getStock(symbol, '3M')
  if (!stock) return null
  const indicators = calculateIndicators(stock)
  return { stock, indicators, insight: explainIndicators(stock, indicators) }
}

