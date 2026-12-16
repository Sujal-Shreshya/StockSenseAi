import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Bot, CircleHelp, Star } from 'lucide-react';
import { api, currency, n, useAct, useGet } from '../api';
import { getMarketSocket } from '../marketSocket';
import { ErrorText, Panel, PriceChart, VolumeChart } from '../ui';
import { CandleIntervalControl, ChangeTag, PageHeading, SignalTag, Skeleton, SourceBadge } from '../components/MarketUI';
const ranges = ['1D', '1W', '1M', '3M', '6M', '1Y', '5Y'];
export default function StockDetail() {
    const { symbol: routeSymbol = 'AAPL' } = useParams();
    const symbol = routeSymbol.toUpperCase();
    const [period, setPeriod] = useState('3M');
    const [candleInterval, setCandleInterval] = useState('default');
    const [analysis, setAnalysis] = useState(null);
    const [analysisError, setAnalysisError] = useState(null);
    const [analysisLoading, setAnalysisLoading] = useState(false);
    const [liveTick, setLiveTick] = useState(null);
    const [streamStatus, setStreamStatus] = useState({ mode: 'connecting', message: 'Checking the live data feed…' });
    const quote = useGet(`/market/quote/${symbol}`, 20000);
    const history = useGet(`/market/history/${symbol}?period=${period}${candleInterval === '15m' ? '&interval=15m' : ''}`, 30000);
    const indicators = useGet(`/market/indicators/${symbol}`, 60000);
    const watchlist = useGet('/watchlist');
    const addWatch = useAct();
    const stock = quote.data;
    const saved = watchlist.data?.find((item) => item.symbol === symbol);
    const displayPrice = liveTick?.price ?? stock?.price;
    const displayChange = stock && liveTick ? ((liveTick.price / stock.previousClose) - 1) * 100 : stock?.changePercent;
    const streamLabel = streamStatus.mode === 'live' ? liveTick ? 'LIVE · TWELVE DATA' : 'STREAM CONNECTED' : streamStatus.mode === 'connecting' ? 'CONNECTING · HISTORICAL' : 'HISTORICAL ONLY';

    useEffect(() => {
        setLiveTick(null);
        setStreamStatus({ mode: 'connecting', message: 'Checking the live data feed…' });
        const socket = getMarketSocket();
        const subscribe = () => socket.emit('market:chart-subscribe', symbol);
        const onTick = (tick) => {
            if (tick.symbol === symbol) setLiveTick(tick);
        };
        const onStatus = (status) => {
            if (status.symbol === symbol) setStreamStatus(status);
        };
        socket.on('connect', subscribe);
        socket.on('market:tick', onTick);
        socket.on('market:chart-status', onStatus);
        if (socket.connected) subscribe();
        return () => {
            socket.off('connect', subscribe);
            socket.off('market:tick', onTick);
            socket.off('market:chart-status', onStatus);
            socket.emit('market:chart-subscribe', null);
        };
    }, [symbol]);

    const runAnalysis = async () => {
        setAnalysisError(null);
        setAnalysisLoading(true);
        try {
            const result = await api('/ai/analyze', 'POST', { symbol });
            setAnalysis(result);
        }
        catch (error) {
            setAnalysisError(error);
        }
        finally {
            setAnalysisLoading(false);
        }
    };
    return <>
    <PageHeading eyebrow={`${stock?.market === 'IN' ? 'INDIA' : stock?.market === 'US' ? 'UNITED STATES' : 'STOCK PROFILE'} · ${stock?.exchange ?? ''}`} title={stock?.name ?? symbol} description={`${symbol}${stock?.sector ? ` · ${stock.sector}` : ''} · ${stock?.market === 'IN' ? 'Indian equity' : 'US equity'}`} action={<div className="detail-actions"><button className="secondary-button" onClick={() => saved ? addWatch.mutate([`/watchlist/${saved.id}`, 'DELETE']) : addWatch.mutate(['/watchlist', 'POST', { symbol }])}><Star size={15} fill={saved ? 'currentColor' : 'none'}/>{saved ? 'Saved' : 'Add to watchlist'}</button><Link className="primary-button" to={`/paper-trading?market=${stock?.market === 'IN' ? 'IN' : 'US'}&symbol=${symbol}`}>Practice trade <ArrowRight size={15}/></Link></div>}/>
    {quote.isPending ? <Skeleton rows={3}/> : <>
      <div className="quote-hero">
        <div><span className="muted">{liveTick ? 'Live market price' : 'Latest available price'}</span><strong>{stock ? currency(displayPrice, stock.currency) : '—'}</strong><div className="quote-move">{stock && <ChangeTag value={displayChange}/>}<small>vs previous close</small></div></div>
        <div className="quote-meta"><span>Open <b>{stock ? currency(stock.open, stock.currency) : '—'}</b></span><span>High <b>{stock ? currency(stock.high, stock.currency) : '—'}</b></span><span>Low <b>{stock ? currency(stock.low, stock.currency) : '—'}</b></span><span>Previous close <b>{stock ? currency(stock.previousClose, stock.currency) : '—'}</b></span><span>Volume <b>{stock?.volume ? stock.volume.toLocaleString() : '—'}</b></span></div>
        <SourceBadge source={liveTick ? liveTick.source : stock?.source} updatedAt={liveTick ? new Date(liveTick.timestamp * 1000).toISOString() : stock?.updatedAt}/>
      </div>
      <ErrorText error={quote.error}/>
    </>}
    <div className="stock-detail-grid">
      <Panel title="Price history" className="chart-panel" extra={<div className="chart-tools"><div className="segmented">{ranges.map((range) => <button key={range} className={period === range ? 'selected' : ''} onClick={() => { setPeriod(range); if (!['1D', '1W'].includes(range)) setCandleInterval('default'); }}>{range}</button>)}</div><CandleIntervalControl period={period} interval={candleInterval} onChange={setCandleInterval}/></div>}>
        <div className="chart-heading"><div><span>{stock?.name ?? symbol}</span><b>{stock ? currency(displayPrice, stock.currency) : '—'}</b></div><div className="chart-heading-right"><span className={`chart-stream-status ${streamStatus.mode === 'live' && liveTick ? 'stream-live' : ''}`} title={streamStatus.message ?? streamStatus.source ?? 'Historical price bars'}><i/>{streamLabel}</span>{stock && <ChangeTag value={displayChange}/>}</div></div>
        {streamStatus.mode === 'unavailable' && <small className="chart-stream-hint">{streamStatus.message}</small>}
        <ErrorText error={history.error}/>
        <PriceChart candles={history.data?.candles ?? []} viewKey={`${symbol}-${period}-${candleInterval}`} liveTick={liveTick} period={period} candleInterval={candleInterval}/>
        <div className="chart-subheading"><b>Trading volume</b><SourceBadge source={history.data?.source}/></div>
        <VolumeChart candles={history.data?.candles ?? []}/>
      </Panel>
      <div className="detail-side">
        <Panel title="AI stock intelligence" extra={<span className="ai-label"><Bot size={14}/> STOCKSENSE AI</span>}>
          {analysis?.analysis ? <div className="ai-analysis-result"><SignalTag signal={analysis.analysis.signal}/><p>{analysis.analysis.summary}</p>
            <div className="factor-list">{analysis.analysis.positiveFactors.map((factor) => <span className="factor-positive" key={factor}>+ {factor}</span>)}{analysis.analysis.cautionFactors.map((factor) => <span className="factor-caution" key={factor}>− {factor}</span>)}</div>
            <small>{analysis.analysis.aiProvider} · {analysis.analysis.source}</small><small>{analysis.analysis.riskNote}</small>
          </div> : <div className="ai-teaser"><span className="ai-orb"><Bot size={20}/></span><p>Get a plain-language reading of this stock's technical signals, tied to the latest available market snapshot.</p></div>}
          <ErrorText error={analysisError}/>
          <button className="ai-button full-button" onClick={runAnalysis} disabled={analysisLoading}>{analysisLoading ? 'Analyzing retrieved data…' : analysis ? 'Refresh analysis' : 'Analyze this stock'} <ArrowRight size={14}/></button>
          <small className="panel-disclaimer">Educational technical analysis. It is not a prediction or financial advice.</small>
        </Panel>
        <Panel title="Key indicators" extra={<span className="muted-label"><CircleHelp size={13}/> 3M history</span>}>
          {indicators.isPending ? <Skeleton rows={4}/> : indicators.data ? <div className="indicator-grid">
            <Indicator label="RSI · 14" value={indicators.data.rsi == null ? '—' : n(indicators.data.rsi, 1)} note={indicators.data.rsi < 30 ? 'Oversold zone' : indicators.data.rsi > 70 ? 'Overbought zone' : 'Middle range'}/>
            <Indicator label="MACD histogram" value={n(indicators.data.macd.histogram, 3)} note={indicators.data.macd.histogram >= 0 ? 'Above signal line' : 'Below signal line'}/>
            <Indicator label="SMA · 20" value={currency(indicators.data.sma20, stock?.currency)} note={stock?.price >= indicators.data.sma20 ? 'Price above average' : 'Price below average'}/>
            <Indicator label="EMA · 12 / 26" value={indicators.data.ema12 > indicators.data.ema26 ? 'Positive cross' : 'Negative cross'} note={`${currency(indicators.data.ema12, stock?.currency)} / ${currency(indicators.data.ema26, stock?.currency)}`}/>
            <Indicator label="Volatility · annualized" value={`${n(indicators.data.volatilityAnnualized, 1)}%`} note="Historical price variation"/>
            <Indicator label="Support / resistance" value={`${currency(indicators.data.support, stock?.currency)} / ${currency(indicators.data.resistance, stock?.currency)}`} note="Recent 20-bar range"/>
          </div> : <ErrorText error={indicators.error}/>}
          <Link className="subtle-link detail-link" to={`/assistant?symbol=${symbol}`}>Ask the AI assistant <ArrowRight size={13}/></Link>
        </Panel>
      </div>
    </div>
    <div className="source-disclaimer"><b>About this data</b><span>Prices and timestamps depend on provider coverage and subscription. Technical indicators use the displayed historical sample; support and resistance are observations, not guaranteed levels.</span></div>
  </>;
}
function Indicator({ label, value, note }) {
    return <div className="indicator-item"><span>{label}</span><b>{value}</b><small>{note}</small></div>;
}
