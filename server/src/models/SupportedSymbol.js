import mongoose from 'mongoose'

const supportedSymbolSchema = new mongoose.Schema({
  symbol: { type: String, required: true, uppercase: true, unique: true },
  enabled: { type: Boolean, required: true, default: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true })
export default mongoose.model('SupportedSymbol', supportedSymbolSchema)
