import mongoose from 'mongoose'

const newsSchema = new mongoose.Schema({
  providerId: { type: String, unique: true, sparse: true },
  title: { type: String, required: true },
  summary: { type: String, default: '' },
  source: { type: String, required: true },
  url: { type: String, required: true },
  publishedAt: { type: Date, required: true, index: true },
  symbols: { type: [String], default: [] },
  sentiment: { type: String, enum: ['positive', 'negative', 'neutral'], default: 'neutral' },
}, { timestamps: true })
export default mongoose.model('News', newsSchema)
