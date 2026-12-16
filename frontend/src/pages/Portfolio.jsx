import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BriefcaseBusiness, ChartPie, Wallet } from 'lucide-react';
import { currency, n, useGet } from '../api';
import { AllocationChart, ErrorText, Panel, PerformanceChart, Table } from '../ui';
import { ChangeTag, PageHeading, Skeleton, StatCard } from '../components/MarketUI';
export default function Portfolio() {
    const [market, setMarket] = useState('US');
    const account = useGet(`/portfolio?market=${market}`, 25000);
    const history = useGet(`/trading/history?market=${market}`, 30000);
    const data = account.data;
    const currencyCode = market === 'IN' ? 'INR' : 'USD';
    const allocations = data?.holdings?.map((holding) => ({ name: holding.symbol, value: holding.value })) ?? [];
    return <>
    <PageHeading eyebrow="REAL-TIME MARK-TO-MARKET · VIRTUAL CAPITAL" title="My portfolio" description="Review your paper holdings, account performance, and asset allocation." action={<div className="market-toggle"><button className={market === 'IN' ? 'selected' : ''} onClick={() => setMarket('IN')}>India · ₹</button><button className={market === 'US' ? 'selected' : ''} onClick={() => setMarket('US')}>United States · $</button></div>}/>
    {account.isPending ? <div className="stat-grid"><Skeleton rows={4}/></div> : data && <>
      <div className="portfolio-summary"><span className="portfolio-icon"><BriefcaseBusiness size={20}/></span><div><span>{market === 'IN' ? 'Indian virtual account' : 'US virtual account'}</span><b>{currency(data.totalValue, data.currency)}</b><small>Current account value · includes virtual cash and open holdings</small></div><span className="portfolio-return"><ChangeTag value={data.returnPercent}/><small>{currency(data.totalReturn, data.currency)} total return</small></span></div>
      <div className="stat-grid compact-stats">
        <StatCard label="Available virtual cash" value={data.cash} code={data.currency} note={`Initial capital ${currency(data.startingCash, data.currency)}`} icon={<Wallet size={16}/>}/>
        <StatCard label="Invested market value" value={data.marketValue} code={data.currency} note={`${data.holdings.length} open positions`} icon={<ChartPie size={16}/>}/>
        <StatCard label="Unrealized P&L" value={currency(data.unrealizedPnl, data.currency)} note="Open position changes" icon={<ChartPie size={16}/>}/>
        <StatCard label="Realized P&L" value={currency(data.realizedPnl, data.currency)} note="Closed paper trades" icon={<ChartPie size={16}/>}/>
      </div>
      <div className="portfolio-charts">
        <Panel title="Account value over time" extra={<span className="muted-label">Recorded every five minutes while active</span>}><PerformanceChart points={data.performance ?? []} currency={data.currency}/></Panel>
        <Panel title="Holdings allocation"><AllocationChart items={allocations} currency={data.currency}/></Panel>
      </div>
      <Panel title="Open holdings" extra={<Link className="subtle-link" to={`/paper-trading?market=${market}`}>Trade with virtual cash <ArrowRight size={13}/></Link>}>
        <Table head={['Company', 'Shares', 'Avg. buy price', 'Latest price', 'Market value', 'Unrealized P&L', '']} empty="No holdings in this virtual account yet. Use Paper Trading to place your first practice order." rows={data.holdings.map((holding) => [<Link className="stock-cell" to={`/stocks/${holding.symbol}`}><span className="ticker-logo">{holding.symbol[0]}</span><span><b>{holding.symbol}</b><small>{holding.companyName}</small></span></Link>, n(holding.shares, 4), currency(holding.averagePrice, data.currency), currency(holding.price, data.currency), currency(holding.value, data.currency), <span className={holding.unrealizedPnl >= 0 ? 'positive-text' : 'negative-text'}>{currency(holding.unrealizedPnl, data.currency)} <small>({holding.unrealizedPercent.toFixed(2)}%)</small></span>, <Link className="table-action" to={`/paper-trading?market=${market}&symbol=${holding.symbol}`}>Sell</Link>])}/>
      </Panel>
      <Panel title="Recent transactions" extra={<span className="muted-label">Paper trades only</span>}>
        {history.isPending ? <Skeleton rows={4}/> : <Table head={['Time', 'Stock', 'Side', 'Shares', 'Price', 'Total', 'Realized P&L']} empty="No transactions have been recorded yet." rows={(history.data ?? []).map((item) => [new Date(item.createdAt).toLocaleString(), <span className="stock-cell"><b>{item.symbol}</b><small>{item.companyName}</small></span>, <span className={`side-label ${item.side.toLowerCase()}`}>{item.side}</span>, n(item.shares, 4), currency(item.price, item.currency), currency(item.total, item.currency), currency(item.realizedPnl, item.currency)])}/>}
      </Panel>
    </>}
    <ErrorText error={account.error ?? history.error}/>
    <p className="footnote">Virtual amounts use provider quotes as available. The Indian and US accounts use separate currencies and balances; they are not converted or summed.</p>
  </>;
}
