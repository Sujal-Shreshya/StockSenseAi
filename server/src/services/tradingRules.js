export function validateQuantity(value) {
  const quantity = Number(value)
  if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) {
    throw Object.assign(new Error('Quantity must be greater than zero and no more than 1,000,000.'), { status: 400 })
  }
  return quantity
}

export function calculateBuy({ cash, price, shares, existingShares = 0, averagePrice = 0 }) {
  const quantity = validateQuantity(shares)
  if (!Number.isFinite(price) || price <= 0) throw Object.assign(new Error('A valid market price is required.'), { status: 400 })
  const total = Number((price * quantity).toFixed(4))
  if (total > cash) throw Object.assign(new Error('Not enough virtual cash for this order.'), { status: 400 })
  const sharesAfter = existingShares + quantity
  return {
    total,
    cashAfter: Number((cash - total).toFixed(4)),
    sharesAfter,
    averagePriceAfter: (existingShares * averagePrice + total) / sharesAfter,
  }
}

export function calculateSell({ cash, price, shares, heldShares, averagePrice }) {
  const quantity = validateQuantity(shares)
  if (!Number.isFinite(price) || price <= 0) throw Object.assign(new Error('A valid market price is required.'), { status: 400 })
  if (!Number.isFinite(heldShares) || quantity > heldShares) throw Object.assign(new Error('You cannot sell more shares than your virtual holdings.'), { status: 400 })
  const total = Number((price * quantity).toFixed(4))
  return {
    total,
    cashAfter: Number((cash + total).toFixed(4)),
    sharesAfter: Number((heldShares - quantity).toFixed(6)),
    realizedPnl: (price - averagePrice) * quantity,
  }
}
