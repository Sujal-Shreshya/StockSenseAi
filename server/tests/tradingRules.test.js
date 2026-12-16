import test from 'node:test'
import assert from 'node:assert/strict'
import { calculateBuy, calculateSell, validateQuantity } from '../src/services/tradingRules.js'

test('buy reduces virtual cash and calculates a weighted average cost', () => {
  const order = calculateBuy({ cash: 10_000, price: 150, shares: 10, existingShares: 10, averagePrice: 100 })
  assert.equal(order.total, 1_500)
  assert.equal(order.cashAfter, 8_500)
  assert.equal(order.sharesAfter, 20)
  assert.equal(order.averagePriceAfter, 125)
})

test('buy rejects an order that would make virtual cash negative', () => {
  assert.throws(() => calculateBuy({ cash: 100, price: 101, shares: 1 }), /Not enough virtual cash/)
})

test('sell returns proceeds and realized profit from average cost', () => {
  const order = calculateSell({ cash: 500, price: 125, shares: 4, heldShares: 8, averagePrice: 100 })
  assert.equal(order.total, 500)
  assert.equal(order.cashAfter, 1_000)
  assert.equal(order.sharesAfter, 4)
  assert.equal(order.realizedPnl, 100)
})

test('sell rejects quantities above the current position', () => {
  assert.throws(() => calculateSell({ cash: 0, price: 10, shares: 2, heldShares: 1, averagePrice: 8 }), /cannot sell more shares/)
})

test('quantity validation rejects zero, negative, and non-finite values', () => {
  for (const value of [0, -1, Infinity, NaN, 1_000_001]) assert.throws(() => validateQuantity(value), /Quantity must be greater/)
  assert.equal(validateQuantity('0.25'), 0.25)
})
