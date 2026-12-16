import axios from 'axios'
import { createHash } from 'node:crypto'
import News from '../models/News.js'
import { stockInfo } from '../market.js'

function headlineSentiment(title) {
  const text = title.toLowerCase()
  const positive = ['beats', 'surge', 'growth', 'record', 'profit', 'upgrade', 'rises', 'gains', 'strong']
  const negative = ['misses', 'drop', 'falls', 'cuts', 'loss', 'downgrade', 'slump', 'lawsuit', 'warns']
  const up = positive.some((word) => text.includes(word))
  const down = negative.some((word) => text.includes(word))
  return up === down ? 'neutral' : up ? 'positive' : 'negative'
}

export async function getNews({ symbol = '', market = '' } = {}) {
  const info = symbol ? stockInfo(symbol) : null
  if (symbol && !info) return []
  const search = info ? `${info.name} stock` : market === 'IN' ? 'Indian stock market' : market === 'US' ? 'US stock market' : 'stock market'
  try {
    const response = await axios.get('https://query1.finance.yahoo.com/v1/finance/search', {
      params: { q: search, quotesCount: 0, newsCount: 15 },
      timeout: 7000,
      headers: { 'User-Agent': 'Mozilla/5.0 StockSense/1.0' },
    })
    const items = (response.data?.news ?? []).flatMap((article) => {
      const url = article.link
      const title = article.title
      if (!url || !title || !article.providerPublishTime) return []
      return [{
        providerId: article.uuid ?? createHash('sha256').update(url).digest('hex'),
        title,
        summary: article.summary ?? '',
        source: article.publisher ?? 'Yahoo Finance',
        url,
        publishedAt: new Date(article.providerPublishTime * 1000),
        symbols: info ? [info.symbol] : [],
        sentiment: headlineSentiment(title),
      }]
    })
    if (items.length) {
      await News.bulkWrite(items.map((item) => ({ updateOne: { filter: { providerId: item.providerId }, update: { $set: item }, upsert: true } })), { ordered: false })
    }
    return items.map(({ providerId, ...item }) => item).sort((a, b) => b.publishedAt - a.publishedAt)
  } catch (error) {
    console.warn(`News provider unavailable: ${error.message}`)
    return []
  }
}

export { headlineSentiment }
