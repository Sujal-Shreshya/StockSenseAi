import test from 'node:test'
import assert from 'node:assert/strict'
import { subscribeChart, unsubscribeChart } from '../src/services/marketStreamService.js'

test('chart stream reports unavailable rather than live without a Twelve Data key', () => {
  const previousKey = process.env.TWELVE_DATA_API_KEY
  const previousMode = process.env.MARKET_DATA
  process.env.TWELVE_DATA_API_KEY = ''
  process.env.MARKET_DATA = 'live'
  try {
    const status = subscribeChart('test-client', 'NVDA')
    assert.equal(status.mode, 'unavailable')
    assert.match(status.message, /Twelve Data API key/)
  } finally {
    unsubscribeChart('test-client')
    if (previousKey === undefined) delete process.env.TWELVE_DATA_API_KEY
    else process.env.TWELVE_DATA_API_KEY = previousKey
    if (previousMode === undefined) delete process.env.MARKET_DATA
    else process.env.MARKET_DATA = previousMode
  }
})

test('chart stream rejects unsupported symbols and market indices', () => {
  const invalid = subscribeChart('test-client', 'NOT_A_SYMBOL')
  assert.equal(invalid.mode, 'unavailable')
  const index = subscribeChart('test-client', 'SPX')
  assert.equal(index.mode, 'unavailable')
  unsubscribeChart('test-client')
})
