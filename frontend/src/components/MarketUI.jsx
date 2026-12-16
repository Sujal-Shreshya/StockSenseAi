import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { currency, n, pct } from '../api';
export function PageHeading({ eyebrow, title, description, action }) {
    return <div className="page-heading"><div>{eyebrow && <span className="eyebrow">{eyebrow}</span>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}
export function StatCard({ label, value, note, change, icon, code }) {
    const positive = (change ?? 0) >= 0;
    return <article className="stat-card"><div className="stat-top"><span>{label}</span>{icon && <i>{icon}</i>}</div><strong>{typeof value === 'number' ? currency(value, code) : value}</strong>
    <div className="stat-foot">{change !== undefined ? <span className={`change-pill ${positive ? 'positive' : 'negative'}`}>{positive ? <ArrowUpRight size={13}/> : <ArrowDownRight size={13}/>}{pct(change)}</span> : <span className="stat-note">{note}</span>}
      {change !== undefined && note && <span className="stat-note">{note}</span>}</div></article>;
}
export function ChangeTag({ value }) {
    if (Math.abs(value) < 0.005)
        return <span className="change-neutral"><Minus size={13}/> 0.00%</span>;
    const positive = value > 0;
    const Icon = positive ? ArrowUpRight : ArrowDownRight;
    return <span className={`change-text ${positive ? 'positive-text' : 'negative-text'}`}><Icon size={13}/>{pct(value)}</span>;
}
export function SignalTag({ signal }) {
    const kind = signal?.toLowerCase() === 'bullish' ? 'bullish' : signal?.toLowerCase() === 'bearish' || signal?.toLowerCase() === 'cautious' ? 'bearish' : 'neutral';
    return <span className={`signal-tag ${kind}`}><span />{signal || '—'}</span>;
}
export function SourceBadge({ source, updatedAt }) {
    const isDemo = source?.toLowerCase().includes('demo');
    const isLive = /real-time|live stream/i.test(source ?? '');
    const tone = isDemo ? 'source-demo' : isLive ? 'source-live' : 'source-historical';
    return <span className={`source-badge ${tone}`} title={updatedAt ? `Provider timestamp: ${new Date(updatedAt).toLocaleString()}` : source}>
    <i />{source ?? 'Data source unavailable'}
  </span>;
}
export function CandleIntervalControl({ period, interval, onChange }) {
    if (!['1D', '1W'].includes(period)) return null;
    const baseInterval = period === '1D' ? '5m' : '30m';
    return <div className="segmented candle-interval-control" role="group" aria-label="Candlestick interval">
      {[{ value: 'default', label: baseInterval }, { value: '15m', label: '15m' }].map((option) => <button type="button" key={option.value} aria-pressed={interval === option.value} className={interval === option.value ? 'selected' : ''} onClick={() => onChange(option.value)}>{option.label}</button>)}
    </div>;
}
export function Skeleton({ rows = 4 }) {
    return <div className="skeleton-stack" aria-label="Loading">{Array.from({ length: rows }, (_, index) => <span key={index} className="skeleton-line"/>)}</div>;
}
export function ErrorState({ message = 'Could not load this data. Check your connection and try again.', action }) {
    return <div className="error-state"><span>!</span><b>Something went wrong</b><p>{message}</p>{action}</div>;
}
export function EmptyState({ title, detail, action }) {
    return <div className="empty-state large-empty"><span className="empty-orbit">◌</span><b>{title}</b>{detail && <p>{detail}</p>}{action}</div>;
}
export const formatVolume = (volume) => !volume ? '—' : `${n(volume / 1_000_000, 1)}M`;
