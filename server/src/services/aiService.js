import axios from 'axios'
import AIAnalysis from '../models/AIAnalysis.js'
import { getMarketOverview } from '../market.js'
import { analyzeSymbol } from './technicalService.js'

function aiProvider() {
  if (process.env.GEMINI_API_KEY) return { name: 'Gemini', model: process.env.GEMINI_MODEL || 'gemini-3.8-flash' }
  if (process.env.OPENAI_API_KEY) return { name: 'OpenAI', model: process.env.OPENAI_MODEL || 'gpt-4.1-mini' }
  return null
}

export function getAIProviderStatus() {
  const provider = aiProvider()
  return { configured: Boolean(provider), provider: provider?.name ?? 'Rules-based fallback', model: provider?.model ?? null }
}

function aiAttribution() {
  const provider = aiProvider()
  return provider ? `${provider.name} · ${provider.model}` : 'Rules-based fallback'
}

function aiErrorMessage(error) {
  const detail = error.response?.data?.error?.message ?? error.response?.data?.message ?? error.message
  const code = error.response?.data?.error?.code
  return [code, detail].filter(Boolean).join(': ').slice(0, 360)
}

async function askAI(instructions, input, format) {
  const provider = aiProvider()
  if (!provider) return null

  if (provider.name === 'Gemini') {
    const payload = {
      model: provider.model,
      system_instruction: instructions,
      input,
      generation_config: { max_output_tokens: 400, thinking_level: 'low' },
    }
    if (format?.schema) payload.response_format = { type: 'text', mime_type: 'application/json', schema: format.schema }
    const response = await axios.post('https://generativelanguage.googleapis.com/v1beta/interactions', payload, {
      // Keep chat responsive when Gemini is unavailable; the caller falls back
      // to the deterministic answer built from the retrieved market snapshot.
      timeout: 12_000,
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Api-Revision': '2026-05-20', 'Content-Type': 'application/json' },
    })
    const body = response.data
    const text = body.output_text ?? body.steps?.flatMap((step) => step.content ?? []).filter((part) => part.type === 'text').map((part) => part.text).join('\n')
    if (!text) throw new Error('Gemini returned an empty answer.')
    return text
  }

  const payload = { model: provider.model, instructions, input, max_output_tokens: 700 }
  if (format) payload.text = { format }
  const response = await axios.post('https://api.openai.com/v1/responses', payload, {
    timeout: 25_000,
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
  })
  const body = response.data
  const text = body.output_text ?? body.output?.flatMap((item) => item.content ?? []).filter((part) => part.type === 'output_text').map((part) => part.text).join('\n')
  if (!text) throw new Error('OpenAI returned an empty answer.')
  return text
}

function logAIUnavailable(operation, error) {
  const provider = aiProvider()
  if (provider) console.warn(`${provider.name} ${operation} unavailable: ${aiErrorMessage(error)}`)
}

export async function generateAnalysis(userId, symbol) {
  const result = await analyzeSymbol(symbol)
  if (!result) return null
  const { stock, indicators, insight } = result
  const facts = {
    symbol: stock.symbol, company: stock.name, market: stock.market, currency: stock.currency,
    price: stock.price, percentChange: stock.changePercent, source: stock.source,
    updatedAt: stock.updatedAt, indicators, rulesAssessment: insight,
  }
  let summary = insight.explanation
  let positives = insight.positiveFactors
  let cautions = insight.cautionFactors
  let provider = 'Explainable technical rules'
  try {
    const generated = await askAI(
      'You are StockSense AI, an educational market-data assistant. Use only facts in the supplied JSON snapshot. Never invent prices, news, company facts, or causes for a price move. State that indicators describe historical data and are not predictions or personalized investment advice. Return concise JSON with keys summary (string), positives (array of strings), cautions (array of strings), and riskNote (string). Explain which supplied indicators support each statement.',
      `Analyze this stock snapshot. Do not add data not present in the snapshot:\n${JSON.stringify(facts)}`,
      {
        type: 'json_schema', name: 'stocksense_stock_analysis', strict: true,
        schema: {
          type: 'object', additionalProperties: false,
          properties: { summary: { type: 'string' }, positives: { type: 'array', items: { type: 'string' } }, cautions: { type: 'array', items: { type: 'string' } }, riskNote: { type: 'string' } },
          required: ['summary', 'positives', 'cautions', 'riskNote'],
        },
      },
    )
    const parsed = JSON.parse(generated.replace(/^```(?:json)?\s*|\s*```$/g, ''))
    summary = String(parsed.summary ?? summary)
    positives = Array.isArray(parsed.positives) ? parsed.positives.map(String).slice(0, 5) : positives
    cautions = Array.isArray(parsed.cautions) ? parsed.cautions.map(String).slice(0, 5) : cautions
    provider = aiAttribution()
  } catch (error) {
    logAIUnavailable('analysis', error)
  }
  const analysis = {
    ...insight,
    summary, positiveFactors: positives, cautionFactors: cautions,
    aiProvider: provider,
    aiMode: ['Gemini', 'OpenAI'].some((name) => provider.startsWith(name)) ? 'ai' : 'demo',
    riskNote: insight.limitation,
  }
  await AIAnalysis.create({ user: userId, kind: 'stock', symbols: [stock.symbol], dataSnapshot: facts, result: analysis, provider })
  return { stock, indicators, analysis }
}

function simpleChatAnswer(message, result) {
  const q = message.toLowerCase()
  const { stock, indicators, insight } = result
  const priceLine = `${stock.symbol} last showed ${stock.currency} ${Number(stock.price).toLocaleString('en-US', { maximumFractionDigits: 2 })}, ${stock.changePercent >= 0 ? 'up' : 'down'} ${Math.abs(stock.changePercent).toFixed(2)}% for the latest provider session. The quote source is ${stock.source}.`
  if (q.includes('rsi')) return `${priceLine}\n\nRSI is ${indicators.rsi?.toFixed(1) ?? 'unavailable'} on this ${indicators.sampleSize}-bar sample. RSI compares recent average gains with losses; readings below about 30 are often called oversold and readings above about 70 overbought. Those levels are context, not buy or sell instructions.`
  if (q.includes('macd')) return `${priceLine}\n\nThe MACD line is ${indicators.macd.line.toFixed(3)} and its signal line is ${indicators.macd.signal.toFixed(3)}. The histogram is ${indicators.macd.histogram.toFixed(3)}, so it is ${indicators.macd.histogram >= 0 ? 'above' : 'below'} the signal line in this sample. MACD compares two moving averages and can lag fast moves.`
  if (q.includes('fall') || q.includes('drop') || q.includes('why')) return `${priceLine}\n\nThe available technical snapshot is ${insight.signal.toLowerCase()}: ${insight.explanation} This data cannot tell us why the move happened. A cause would require verified company or market news, which is not included in this snapshot.`
  if (q.includes('risk')) return `${priceLine}\n\nAnnualized historical volatility is ${indicators.volatilityAnnualized.toFixed(1)}% in this sample. Recent support and resistance observations are ${stock.currency} ${indicators.support.toFixed(2)} and ${stock.currency} ${indicators.resistance.toFixed(2)}. These are descriptive levels, not guaranteed floors or ceilings.`
  return `${priceLine}\n\nThe indicator engine classifies this sample as ${insight.signal.toLowerCase()}. ${insight.explanation} RSI is ${indicators.rsi?.toFixed(1) ?? 'unavailable'}; MACD histogram is ${indicators.macd.histogram.toFixed(3)}; the 20-session average is ${stock.currency} ${indicators.sma20.toFixed(2)}. ${insight.limitation}`
}

export async function answerAssistant(userId, { message, symbol, history = [] }) {
  const result = await analyzeSymbol(symbol)
  if (!result) return null
  const { stock, indicators, insight } = result
  const snapshot = {
    symbol: stock.symbol, company: stock.name, market: stock.market, currency: stock.currency,
    price: stock.price, percentChange: stock.changePercent, source: stock.source,
    updatedAt: stock.updatedAt, indicators, technicalSummary: insight,
  }
  let answer = simpleChatAnswer(message, result)
  let provider = 'Rules-based demo assistant'
  try {
    const generated = await askAI(
      'You are the StockSense AI educational assistant. Answer in plain language using only the supplied retrieved stock snapshot and basic well-known definitions of technical indicators. Do not invent news, prices, statistics, or why a stock moved. Say when the snapshot cannot answer. This is informational, not financial advice. Mention the data source and timestamp when discussing the quote.',
      `Selected stock data:\n${JSON.stringify(snapshot)}\n\nRecent conversation (may be empty):\n${JSON.stringify(history)}\n\nUser question: ${message}`,
    )
    if (generated) { answer = generated; provider = aiAttribution() }
  } catch (error) {
    logAIUnavailable('assistant', error)
  }
  await AIAnalysis.create({ user: userId, kind: 'stock', symbols: [stock.symbol], dataSnapshot: snapshot, result: { question: message, answer }, provider })
  return { answer, provider, source: stock.source, updatedAt: stock.updatedAt }
}

export async function compareStocks(userId, symbols) {
  const results = await Promise.all(symbols.map((symbol) => analyzeSymbol(symbol)))
  if (results.some((result) => !result)) return null
  const snapshots = results.map(({ stock, indicators, insight }) => ({
    symbol: stock.symbol, company: stock.name, market: stock.market, currency: stock.currency,
    price: stock.price, dailyChangePercent: stock.changePercent, source: stock.source,
    rsi: indicators.rsi, macd: indicators.macd, volatility: indicators.volatilityAnnualized,
    returnFromFirstBarPercent: +((stock.price / stock.candles[0].close - 1) * 100).toFixed(2), signal: insight.signal,
  }))
  let summary = snapshots.map((item) => `${item.symbol}: ${item.returnFromFirstBarPercent >= 0 ? '+' : ''}${item.returnFromFirstBarPercent}% from the first visible bar, ${item.signal.toLowerCase()} technical snapshot.`).join(' ')
  let provider = 'Calculated from retrieved market history'
  try {
    const generated = await askAI(
      'Compare only the supplied stocks using the exact figures provided. Explain that the periods and currencies may differ. Do not invent fundamental data or make a recommendation. Use clear educational language.',
      `Compare these retrieved snapshots:\n${JSON.stringify(snapshots)}`,
    )
    if (generated) { summary = generated; provider = aiAttribution() }
  } catch (error) {
    logAIUnavailable('comparison', error)
  }
  const output = { stocks: snapshots, summary, provider, limitation: 'Historical performance does not predict future returns. Informational only.' }
  await AIAnalysis.create({ user: userId, kind: 'comparison', symbols: snapshots.map((item) => item.symbol), dataSnapshot: snapshots, result: output, provider })
  return output
}

export async function summarizeArticle(userId, article) {
  const snapshot = {
    title: String(article.title ?? '').slice(0, 500),
    publisher: String(article.source ?? '').slice(0, 120),
    publishedAt: String(article.publishedAt ?? ''),
    providedAbstract: String(article.summary ?? '').slice(0, 3000),
    url: String(article.url ?? '').slice(0, 1000),
  }
  if (!snapshot.title || !snapshot.url) throw Object.assign(new Error('Select an article from the verified news feed.'), { status: 400 })
  let summary = snapshot.providedAbstract || 'The news provider supplied a headline without an article summary. Open the source to read the full report.'
  let provider = 'Publisher headline and abstract'
  try {
    const generated = await askAI(
      'Summarize only the supplied article headline and abstract in two short sentences. Do not infer market impact or add facts. If the abstract is empty, say that only a headline was supplied. This is informational, not investment advice.',
      JSON.stringify(snapshot),
    )
    if (generated) { summary = generated; provider = aiAttribution() }
  } catch (error) {
    logAIUnavailable('news summary', error)
  }
  const output = { summary, provider, title: snapshot.title, url: snapshot.url, limitation: 'Summary is based only on the supplied headline and abstract; open the publisher article for full context.' }
  await AIAnalysis.create({ user: userId, kind: 'news', symbols: [], dataSnapshot: snapshot, result: output, provider })
  return output
}

export async function generateMarketBrief(userId) {
  const overview = await getMarketOverview()
  const snapshot = {
    updatedAt: overview.updatedAt,
    source: overview.source,
    indexes: overview.indexes.map(({ symbol, name, price, changePercent, source }) => ({ symbol, name, price, changePercent, source })),
    gainers: overview.gainers.slice(0, 4).map(({ symbol, name, price, changePercent }) => ({ symbol, name, price, changePercent })),
    losers: overview.losers.slice(0, 4).map(({ symbol, name, price, changePercent }) => ({ symbol, name, price, changePercent })),
  }
  const up = snapshot.gainers.map((item) => item.symbol).join(', ') || 'none in the sample'
  const down = snapshot.losers.map((item) => item.symbol).join(', ') || 'none in the sample'
  let summary = `In the available market sample, the strongest daily movers are ${up}. The weakest are ${down}. These are provider snapshots, not a broad market forecast.`
  let provider = 'Data summary fallback'
  try {
    const generated = await askAI(
      'Write a concise market brief using only the supplied observed index and stock data. Do not describe reasons, forecasts, or headlines because none are supplied. Explicitly call out demo or delayed sources. Use two or three sentences and a neutral tone.',
      JSON.stringify(snapshot),
    )
    if (generated) { summary = generated; provider = aiAttribution() }
  } catch (error) {
    logAIUnavailable('market brief', error)
  }
  const output = { summary, provider, source: snapshot.source, updatedAt: snapshot.updatedAt, limitation: 'This brief summarizes retrieved prices only; it does not explain causes or predict future returns.' }
  await AIAnalysis.create({ user: userId, kind: 'stock', symbols: snapshot.gainers.concat(snapshot.losers).map((item) => item.symbol), dataSnapshot: snapshot, result: output, provider })
  return output
}

