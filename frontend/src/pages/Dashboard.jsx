import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Globe2, Sparkles, Wallet } from 'lucide-react';
import { api, currency, useGet } from '../api';
import { getMarketSocket } from '../marketSocket';
import { ErrorText, Panel, PriceChart, Table } from '../ui';
import { CandleIntervalControl, ChangeTag, PageHeading, Skeleton, SourceBadge, StatCard } from '../components/MarketUI';
export default function Dashboard() {
    const overview = useGet('/market/overview', 30000);
    const accounts = useGet('/portfolio', 30000);
    const watchlist = useGet('/watchlist', 30000);
    const [symbol, setSymbol] = useState('NVDA');
    const [period, setPeriod] = useState('1M');
    const [candleInterval, setCandleInterval] = useState('default');
    const [liveTick, setLiveTick] = useState(null);
    const history = useGet(`/market/history/${symbol}?period=${period}${candleInterval === '15m' ? '&interval=15m' : ''}`, 30000);
    const [brief, setBrief] = useState(null);
    const [briefError, setBriefError] = useState(null);
    const [briefLoading, setBriefLoading] = useState(false);
    const data = overview.data;
    const portfolios = accounts.data ?? [];
    const us = portfolios.find((item) => item.market === 'US');
    const india = portfolios.find((item) => item.market === 'IN');
    const stocks = data?.stocks ?? [];
    const averageMove = stocks.length ? stocks.reduce((sum, item) => sum + item.changePercent, 0) / stocks.length : 0;
    const upCount = stocks.filter((item) => item.changePercent >= 0).length;
    const selected = stocks.find((item) => item.symbol === symbol) ?? stocks[0];
    const chartTick = liveTick?.symbol === selected?.symbol ? liveTick : null;
    const chartPrice = chartTick?.price ?? selected?.price;
    const chartChange = chartTick && selected ? ((chartTick.price / selected.previousClose) - 1) * 100 : selected?.changePercent;
    const chartIntervalLabel = candleInterval === '15m' ? '15m' : period === '1D' ? '5m' : period === '1W' ? '30m' : period === '5Y' ? '1W' : '1D';
    const [moverType, setMoverType] = useState('gainers');
    const recentMovers = moverType === 'gainers' ? (data?.gainers ?? []) : (data?.losers ?? []);
    const providerSources = [...new Set(stocks.map((item) => item.source))];

    useEffect(() => {
        setLiveTick(null);
        const socket = getMarketSocket();
        const subscribe = () => socket.emit('market:chart-subscribe', symbol);
        const onTick = (tick) => {
            if (tick.symbol === symbol) setLiveTick(tick);
        };
        socket.on('connect', subscribe);
        socket.on('market:tick', onTick);
        if (socket.connected) subscribe();
        return () => {
            socket.off('connect', subscribe);
            socket.off('market:tick', onTick);
            socket.emit('market:chart-subscribe', null);
        };
    }, [symbol]);

    const createBrief = async () => {
        setBriefError(null);
        setBriefLoading(true);
        try {
            setBrief(await api('/ai/market-brief', 'POST'));
        }
        catch (error) {
            setBriefError(error);
        }
        finally {
            setBriefLoading(false);
        }
    };
    return <>
    <PageHeading eyebrow="YOUR MARKET BRIEFING" title="Market overview" description="A clearer view of the Indian and US markets, powered by the latest available data." action={<Link className="primary-button" to="/markets">Explore markets <ArrowRight size={15}/></Link>}/>
    <div className="data-ribbon"><span className="ribbon-dot"/> Quotes refresh through the connected provider <span className="ribbon-sep">·</span><span>Paper trading only</span><span className="ribbon-source"><SourceBadge source={data?.source ?? 'Waiting for data'} updatedAt={data?.updatedAt}/></span></div>

    {overview.isPending ? <div className="stat-grid"><Skeleton rows={4}/></div> : <div className="stat-grid">
      <StatCard label="US virtual equity" value={us?.totalValue ?? 100000} code="USD" note="Starting balance $100,000" icon={<Wallet size={17}/>} change={us?.returnPercent ?? 0}/>
      <StatCard label="India virtual equity" value={india?.totalValue ?? 1000000} code="INR" note="Starting balance ₹10 lakh" icon={<Globe2 size={17}/>} change={india?.returnPercent ?? 0}/>
      <StatCard label="Market breadth" value={stocks.length ? `${upCount} / ${stocks.length} advancing` : '—'} note={`${stocks.length - upCount} declining in the tracked sample`} icon={<BarChart3 size={17}/>} change={averageMove}/>
      <StatCard label="Tracked equities" value={stocks.length || '—'} note="NSE · NASDAQ · NYSE" icon={<Sparkles size={17}/>}/>
    </div>}

    <div className="index-grid">
      {(data?.indexes ?? []).map((index) => <div className="index-card" key={index.symbol}><div className="index-card-top"><span>{index.name}</span><span className="index-market">{index.market}</span></div><b>{currency(index.price, index.currency)}</b><ChangeTag value={index.changePercent}/><span className="index-source">{index.source}</span></div>)}
      {overview.isError && <ErrorText error={overview.error}/>}
    </div>

    <div className="dashboard-main-grid">
      <Panel title="Market performance" className="chart-panel" extra={<div className="chart-tools">
        <select className="stock-select" value={symbol} onChange={(event) => setSymbol(event.target.value)} aria-label="Chart stock">
          {stocks.map((item) => <option key={item.symbol} value={item.symbol}>{item.symbol}</option>)}
        </select>
        <div className="segmented">{['1D', '1W', '1M', '3M', '6M', '1Y', '5Y'].map((range) => <button key={range} onClick={() => { setPeriod(range); if (!['1D', '1W'].includes(range)) setCandleInterval('default'); }} className={period === range ? 'selected' : ''}>{range}</button>)}</div>
        <CandleIntervalControl period={period} interval={candleInterval} onChange={setCandleInterval}/>
      </div>}>
        <div className="chart-heading"><div><span>{selected?.name ?? 'Select a stock'}</span><b>{selected ? currency(chartPrice, selected.currency) : '—'}</b></div><div>{selected && <ChangeTag value={chartChange}/>}<span className="chart-time">{selected?.exchange ?? ''} · {chartTick ? `live ${chartIntervalLabel}` : `${history.data?.interval ?? chartIntervalLabel} historical`} bars</span></div></div>
        <ErrorText error={history.error}/>
        <PriceChart candles={history.data?.candles ?? []} viewKey={`${symbol}-${period}-${candleInterval}`} liveTick={chartTick} period={period} candleInterval={candleInterval}/>
        <div className="chart-footer"><SourceBadge source={chartTick ? chartTick.source : history.data?.source} updatedAt={chartTick ? new Date(chartTick.timestamp * 1000).toISOString() : undefined}/><span>History is limited to provider coverage and the selected exchange.</span></div>
      </Panel>
      <Panel title="AI market brief" className="ai-brief-panel" extra={<span className="ai-label"><Sparkles size={13}/> AI INSIGHT</span>}>
        <div className="brief-orb"><Sparkles size={17}/></div>
        <h3>A measured read on today’s market</h3>
        <p className="muted">Summarize the latest retrieved index and stock moves. The assistant will not infer causes without verified news.</p>
        {brief ? <div className="brief-result"><p>{brief.summary}</p><span>{brief.provider} · {brief.source}</span><small>{brief.limitation}</small></div> : <div className="brief-placeholder"><span>↗</span><span>Grounded in retrieved prices and timestamps</span></div>}
        <ErrorText error={briefError}/>
        <button className="ai-button" onClick={createBrief} disabled={briefLoading}>{briefLoading ? 'Preparing brief…' : 'Generate market brief'} <ArrowRight size={14}/></button>
      </Panel>
    </div>

    <div className="dashboard-lower-grid">
      <Panel title="Market movers" extra={<div className="panel-actions"><div className="segmented"><button className={moverType === 'gainers' ? 'selected' : ''} onClick={() => setMoverType('gainers')}>Top gainers</button><button className={moverType === 'losers' ? 'selected' : ''} onClick={() => setMoverType('losers')}>Top losers</button></div><Link className="subtle-link" to="/markets">View all <ArrowRight size={13}/></Link></div>}>
        <Table head={['Stock', 'Market', 'Price', 'Day change', 'Signal']} empty={overview.isPending ? 'Loading market data…' : 'No provider quotes are available.'} rows={recentMovers.map((item) => [
            <Link className="stock-cell" to={`/stocks/${item.symbol}`}><span className="ticker-logo">{item.symbol.slice(0, 1)}</span><span><b>{item.symbol}</b><small>{item.name}</small></span></Link>,
            <span className="exchange-cell">{item.exchange}</span>, currency(item.price, item.currency), <ChangeTag value={item.changePercent}/>,
            <span className="signal-tag neutral"><span />Review</span>,
        ])}/>
      </Panel>
      <Panel title="Your watchlist" extra={<Link className="subtle-link" to="/watchlist">Manage <ArrowRight size={13}/></Link>}>
        {watchlist.data?.length ? <div className="watch-preview">{watchlist.data.slice(0, 5).map((item) => <Link className="watch-preview-row" to={`/stocks/${item.symbol}`} key={item.id}>
          <span className={`ticker-logo ${item.market === 'IN' ? 'indian-logo' : ''}`}>{item.symbol.slice(0, 1)}</span><span className="watch-preview-name"><b>{item.symbol}</b><small>{item.quote?.name}</small></span>
          <span className="watch-preview-price"><b>{currency(item.quote?.price ?? 0, item.quote?.currency)}</b><ChangeTag value={item.quote?.changePercent ?? 0}/></span>
        </Link>)}</div> : <div className="empty-state"><p>Your watchlist is ready for your first stock.</p><Link to="/markets">Browse the market <ArrowRight size={13}/></Link></div>}
      </Panel>
    </div>
    {providerSources.some((source) => source.includes('Demo')) && <div className="demo-note"><b>Some symbols are using demo fallback data.</b> A configured API key can still be rejected or lack access to specific data. Check the backend terminal for provider errors; demo prices are not live.</div>}
  </>;
}
