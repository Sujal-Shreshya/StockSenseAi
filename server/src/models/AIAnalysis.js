import mongoose from 'mongoose'

const aiAnalysisSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['stock', 'comparison', 'news'], required: true },
  symbols: { type: [String], default: [] },
  dataSnapshot: { type: mongoose.Schema.Types.Mixed, required: true },
  result: { type: mongoose.Schema.Types.Mixed, required: true },
  provider: { type: String, default: 'rules-demo' },
}, { timestamps: true })
aiAnalysisSchema.index({ user: 1, createdAt: -1 })
export default mongoose.model('AIAnalysis', aiAnalysisSchema)
