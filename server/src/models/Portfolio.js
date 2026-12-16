import mongoose from 'mongoose'

const pointSchema = new mongoose.Schema({ at: { type: Date, default: Date.now }, value: { type: Number, required: true } }, { _id: false })
const portfolioSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  market: { type: String, enum: ['IN', 'US'], required: true },
  currency: { type: String, enum: ['INR', 'USD'], required: true },
  cash: { type: Number, required: true, min: 0 },
  startingCash: { type: Number, required: true, min: 0 },
  realizedPnl: { type: Number, default: 0 },
  performance: { type: [pointSchema], default: [] },
}, { timestamps: true })
portfolioSchema.index({ user: 1, market: 1 }, { unique: true })
export default mongoose.model('Portfolio', portfolioSchema)
