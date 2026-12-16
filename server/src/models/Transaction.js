import mongoose from 'mongoose'

const transactionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  portfolio: { type: mongoose.Schema.Types.ObjectId, ref: 'Portfolio', required: true },
  market: { type: String, enum: ['IN', 'US'], required: true },
  currency: { type: String, enum: ['INR', 'USD'], required: true },
  symbol: { type: String, required: true, uppercase: true },
  companyName: { type: String, required: true },
  side: { type: String, enum: ['BUY', 'SELL'], required: true },
  shares: { type: Number, required: true, min: 0 },
  price: { type: Number, required: true, min: 0 },
  total: { type: Number, required: true, min: 0 },
  realizedPnl: { type: Number, default: 0 },
}, { timestamps: true })
transactionSchema.index({ user: 1, createdAt: -1 })
export default mongoose.model('Transaction', transactionSchema)
