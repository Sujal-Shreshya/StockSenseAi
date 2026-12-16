import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateIndicators, explainIndicators } from '../src/services/technicalService.js'

function risingStock() {
  const candles = Array.from({ length: 30 }, (_, index) => {
    const close = 100 + index
    return {
      time: 1_700_000_000 + index * 86_400,
      open: close - 0.5,
      high: close + 2,
      low: close - 2,
      close,
      volume: (index + 1) * 100,
    }
  })
  return {
    symbol: 'DEMO', name: 'Demonstration Company', market: 'US', currency: 'USD',
    changePercent: 1.2, source: 'Test fixture', historySource: 'Test fixture', isDemo: false,
    updatedAt: '2026-12-16T00:00:00.000Z', candles,
  }
}

test('technical indicators use the supplied price and volume history', () => {
  const stock = risingStock()
  const indicators = calculateIndicators(stock)
  assert.equal(indicators.price, 129)
  assert.equal(indicators.rsi, 100)
  assert.equal(indicators.sma20, 119.5)
  assert.equal(indicators.averageVolume20, 2_050)
  assert.equal(indicators.support, 108)
  assert.equal(indicators.resistance, 131)
  assert.equal(indicators.sampleSize, 30)
  assert.ok(indicators.bollinger.upper > indicators.bollinger.middle)
  assert.ok(indicators.bollinger.middle > indicators.bollinger.lower)
})

test('indicator analysis explains the signal and its data limitation', () => {
  const stock = risingStock()
  const insight = explainIndicators(stock, calculateIndicators(stock))
  assert.equal(insight.signal, 'Bullish')
  assert.ok(insight.positiveFactors.length > 0)
  assert.match(insight.explanation, /DEMO has a bullish technical snapshot/)
  assert.match(insight.limitation, /historical technical snapshot/)
  assert.equal(insight.updatedAt, stock.updatedAt)
})

test('indicator calculation rejects too little history', () => {
  assert.throws(() => calculateIndicators({ symbol: 'DEMO', candles: [] }), /Not enough historical data/)
})
