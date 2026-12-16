import mongoose from 'mongoose'

const stockDataCacheSchema = new mongoose.Schema({
  key: { type: String, unique: true, required: true },
  symbol: { type: String, required: true, index: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}, { timestamps: true })
export default mongoose.model('StockDataCache', stockDataCacheSchema)
