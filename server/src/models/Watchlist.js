import mongoose from 'mongoose'

const watchlistSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  market: { type: String, enum: ['IN', 'US'], required: true },
  symbol: { type: String, required: true, uppercase: true, trim: true },
}, { timestamps: true })
watchlistSchema.index({ user: 1, market: 1, symbol: 1 }, { unique: true })
export default mongoose.model('Watchlist', watchlistSchema)
