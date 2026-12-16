import jwt from 'jsonwebtoken'
import User from '../models/User.js'

const secret = () => process.env.JWT_SECRET || 'stocksense-local-development-secret-change-me'

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.stocksense_token
    if (!token) return res.status(401).json({ message: 'Please sign in to continue.' })
    const payload = jwt.verify(token, secret())
    const user = await User.findById(payload.sub)
    if (!user || user.status !== 'active') return res.status(401).json({ message: 'Your session is no longer active.' })
    req.user = user
    next()
  } catch {
    res.status(401).json({ message: 'Please sign in again.' })
  }
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).json({ message: 'Administrator access is required.' })
  next()
}

