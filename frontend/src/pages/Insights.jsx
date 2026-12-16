import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Bot, Check, CircleAlert, Sparkles } from 'lucide-react';
import { api, currency, n, useGet } from '../api';
import { ErrorText, Panel } from '../ui';
import { PageHeading, SignalTag, SourceBadge } from '../components/MarketUI';
export default function Insights() {
    const [params, setParams] = useSearchParams();
    const [symbol, setSymbol] = useState(params.get('symbol') ?? 'NVDA');
    const [result, setResult] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const symbols = useGet('/market/search', 60000);
    const history = useGet('/ai/history');
    const options = useMemo(() => symbols.data?.items ?? [], [symbols.data]);
    const analyze = async () => {
        if (!symbol)
            return;
        setLoading(true);
        setError(null);
        setParams({ symbol });
        try {
            setResult(await api('/ai/analyze', 'POST', { symbol }));
        }
        catch (reason) {
            setError(reason);
        }
        finally {
            setLoading(false);
        }
    };
    const analysis = result?.analysis;
    const indicators = result?.indicators;
    const stock = result?.stock;
    return <>
    <PageHeading eyebrow="EXPLAINABLE STOCK INTELLIGENCE" title="AI stock analysis" description="Read the indicator evidence behind each stock snapshot, with a clear data source and limitation."/>
    <div className="analysis-picker">
      <label>Choose an equity<select value={symbol} onChange={(event) => setSymbol(event.target.value)}>{options.map((item) => <option key={item.symbol} value={item.symbol}>{item.symbol} · {item.name} ({item.market})</option>)}</select></label>
      <button className="ai-button" onClick={analyze} disabled={loading || !symbol}>{loading ? 'Analyzing retrieved data…' : <><Sparkles size={15}/> Generate explainable analysis <ArrowRight size={14}/></>}</button>
      <span className="muted-label">Uses the latest quote and 3-month history</span>
    </div>
    <ErrorText error={error}/>
    {analysis && <div className="analysis-result-grid">
      <Panel title="Signal and summary" className="analysis-lead">
        <div className="analysis-symbol-row"><div><span className="eyebrow">{stock.symbol} · {stock.market} · {stock.exchange}</span><h2>{stock.name}</h2><b>{currency(stock.price, stock.currency)}</b><span className="analysis-change">{stock.changePercent >= 0 ? '+' : ''}{n(stock.changePercent)}% latest session</span></div><SignalTag signal={analysis.signal}/></div>
        <p className="analysis-summary">{analysis.summary}</p>
        <div className="analysis-meta"><span>Provider <b>{analysis.aiProvider}</b></span><span>Quote <SourceBadge source={analysis.source} updatedAt={analysis.updatedAt}/></span><span>Risk view <b>{analysis.risk}</b></span><span>Trend checks <b>{analysis.alignment}</b></span></div>
        <div className="analysis-caveat"><CircleAlert size={16}/><span>{analysis.riskNote}</span></div>
        <Link className="subtle-link" to={`/stocks/${stock.symbol}`}>Open stock detail <ArrowRight size={13}/></Link>
      </Panel>
      <Panel title="What the indicators say" extra={<span className="muted-label">Explainable evidence</span>}>
        <div className="indicator-readout-grid">
          <Readout label="RSI · 14" value={n(indicators.rsi, 1)} help="Relative strength over 14 bars"/>
          <Readout label="MACD histogram" value={n(indicators.macd.histogram, 3)} help="MACD line minus signal line"/>
          <Readout label="SMA · 20" value={currency(indicators.sma20, stock.currency)} help="20-bar simple average"/>
          <Readout label="EMA · 12 / 26" value={`${currency(indicators.ema12, stock.currency)} / ${currency(indicators.ema26, stock.currency)}`} help="Short and long exponential averages"/>
          <Readout label="Bollinger band" value={`${currency(indicators.bollinger.lower, stock.currency)} – ${currency(indicators.bollinger.upper, stock.currency)}`} help="20-bar mean ± 2 standard deviations"/>
          <Readout label="Average volume" value={indicators.averageVolume20.toLocaleString()} help="Average volume over 20 bars"/>
          <Readout label="Annualized volatility" value={`${n(indicators.volatilityAnnualized, 1)}%`} help="Historical return variability estimate"/>
          <Readout label="Recent range" value={`${currency(indicators.support, stock.currency)} – ${currency(indicators.resistance, stock.currency)}`} help="Lowest low / highest high in last 20 bars"/>
        </div>
      </Panel>
      <Panel title="Positive factors" className="factor-panel"><div className="factor-list">{analysis.positiveFactors.map((factor) => <div className="factor-row positive-factor" key={factor}><Check size={15}/>{factor}</div>)}</div></Panel>
      <Panel title="Risks and cautions" className="factor-panel"><div className="factor-list">{analysis.cautionFactors.map((factor) => <div className="factor-row caution-factor" key={factor}><CircleAlert size={15}/>{factor}</div>)}</div></Panel>
    </div>}
    {!analysis && <div className="ai-empty-workspace"><span className="ai-orb large-orb"><Bot size={26}/></span><h2>Make the signal explain itself</h2><p>Choose a ticker to see RSI, MACD, moving averages, volatility, and the factors that shape its technical label.</p></div>}
    <Panel title="Recent analyses" extra={<span className="muted-label">Saved to your account</span>}>
      <div className="recent-analysis-list">{(history.data ?? []).filter((item) => item.kind === 'stock').slice(0, 6).map((item) => <button className="recent-analysis-item" key={item._id} onClick={() => { setSymbol(item.symbols?.[0] ?? ''); setParams({ symbol: item.symbols?.[0] ?? '' }); }}>
        <span className="ticker-logo">{item.symbols?.[0]?.[0] ?? 'A'}</span><span><b>{item.symbols?.join(', ')}</b><small>{item.provider} · {new Date(item.createdAt).toLocaleString()}</small></span><ArrowRight size={14}/>
      </button>)}</div>
      {!history.isPending && !(history.data ?? []).some((item) => item.kind === 'stock') && <p className="muted">Your completed stock analyses will appear here.</p>}
    </Panel>
  </>;
}
function Readout({ label, value, help }) {
    return <div className="readout"><span>{label}</span><b>{value}</b><small>{help}</small></div>;
}
