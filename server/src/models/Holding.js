import mongoose from 'mongoose'

const holdingSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  portfolio: { type: mongoose.Schema.Types.ObjectId, ref: 'Portfolio', required: true, index: true },
  market: { type: String, enum: ['IN', 'US'], required: true },
  symbol: { type: String, required: true, uppercase: true, trim: true },
  companyName: { type: String, required: true },
  shares: { type: Number, min: 0, required: true },
  averagePrice: { type: Number, min: 0, required: true },
}, { timestamps: true })
holdingSchema.index({ portfolio: 1, symbol: 1 }, { unique: true })
export default mongoose.model('Holding', holdingSchema)
