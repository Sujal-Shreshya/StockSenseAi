import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowUpRight, CircleDollarSign, ShieldCheck } from 'lucide-react';
import { currency, n, useAct, useGet } from '../api';
import { ErrorText, Panel, Table } from '../ui';
import { ChangeTag, PageHeading, Skeleton } from '../components/MarketUI';
export default function PaperTrade() {
    const [params, setParams] = useSearchParams();
    const initialSymbol = params.get('symbol') ?? '';
    const market = params.get('market') === 'IN' ? 'IN' : 'US';
    const [symbol, setSymbol] = useState(initialSymbol);
    const [shares, setShares] = useState('1');
    const [side, setSide] = useState('BUY');
    const account = useGet(`/portfolio?market=${market}`, 20000);
    const quote = useGet(symbol ? `/market/quote/${symbol.toUpperCase()}` : '/market/quote/AAPL', 20000);
    const stocks = useGet(`/market/search?market=${market}`, 60000);
    const history = useGet(`/trading/history?market=${market}`, 20000);
    const act = useAct();
    const activeAccount = account.data;
    const pickedQuote = symbol ? quote.data : null;
    const estimated = (Number(shares) || 0) * (pickedQuote?.price ?? 0);
    const compatible = stocks.data?.items ?? [];
    const holdings = activeAccount?.holdings ?? [];
    const myShares = holdings.find((holding) => holding.symbol === symbol.toUpperCase())?.shares ?? 0;
    const submit = (event) => {
        event.preventDefault();
        if (!symbol || !Number(shares))
            return;
        act.mutate([`/trading/${side.toLowerCase()}`, 'POST', { symbol: symbol.toUpperCase(), shares: Number(shares) }]);
    };
    const marketCurrency = market === 'IN' ? 'INR' : 'USD';
    const transactions = useMemo(() => history.data ?? [], [history.data]);
    return <>
    <PageHeading eyebrow="VIRTUAL CAPITAL · NO BROKER CONNECTION" title="Paper trading arena" description="Practice a trade using a realistic price snapshot and your dedicated virtual-market balance." action={<div className="market-toggle"><button className={market === 'IN' ? 'selected' : ''} onClick={() => { setSymbol(''); setParams({ market: 'IN' }); }}>India · ₹</button><button className={market === 'US' ? 'selected' : ''} onClick={() => { setSymbol(''); setParams({ market: 'US' }); }}>US · $</button></div>}/>
    <div className="paper-warning"><ShieldCheck size={17}/><span><b>Simulation only.</b> No real orders, broker connection or money movement. Holdings and transactions are saved to your MongoDB account.</span></div>
    {account.isPending ? <Skeleton rows={3}/> : activeAccount && <div className="stat-grid compact-stats">
      <div className="stat-card"><div className="stat-top"><span>Virtual cash available</span><CircleDollarSign size={17}/></div><strong>{currency(activeAccount.cash, activeAccount.currency)}</strong><div className="stat-foot"><span className="stat-note">of {currency(activeAccount.startingCash, activeAccount.currency)} starting capital</span></div></div>
      <div className="stat-card"><div className="stat-top"><span>Market value</span><CircleDollarSign size={17}/></div><strong>{currency(activeAccount.marketValue, activeAccount.currency)}</strong><div className="stat-foot"><span className="stat-note">{holdings.length} open positions</span></div></div>
      <div className="stat-card"><div className="stat-top"><span>Unrealized P&amp;L</span><CircleDollarSign size={17}/></div><strong className={activeAccount.unrealizedPnl >= 0 ? 'positive-text' : 'negative-text'}>{currency(activeAccount.unrealizedPnl, activeAccount.currency)}</strong><div className="stat-foot"><ChangeTag value={activeAccount.totalValue ? activeAccount.unrealizedPnl / activeAccount.totalValue * 100 : 0}/></div></div>
      <div className="stat-card"><div className="stat-top"><span>Realized P&amp;L</span><CircleDollarSign size={17}/></div><strong className={activeAccount.realizedPnl >= 0 ? 'positive-text' : 'negative-text'}>{currency(activeAccount.realizedPnl, activeAccount.currency)}</strong><div className="stat-foot"><span className="stat-note">Closed paper trades</span></div></div>
    </div>}
    <div className="paper-layout">
      <Panel title="Place a virtual order" className="order-panel" extra={<span className="market-chip">{market === 'IN' ? 'NSE' : 'NASDAQ · NYSE'}</span>}>
        <form onSubmit={submit} className="order-form">
          <div className="side-switch"><button type="button" className={side === 'BUY' ? 'buy-selected' : ''} onClick={() => setSide('BUY')}><ArrowDownLeft size={15}/> Buy</button><button type="button" className={side === 'SELL' ? 'sell-selected' : ''} onClick={() => setSide('SELL')}><ArrowUpRight size={15}/> Sell</button></div>
          <label>Stock ticker<select value={symbol} required onChange={(event) => setSymbol(event.target.value)}><option value="">Choose a symbol</option>{compatible.map((item) => <option value={item.symbol} key={item.symbol}>{item.symbol} · {item.name}</option>)}</select></label>
          <label>Quantity in shares<input type="number" step="0.0001" min="0.0001" max="1000000" required value={shares} onChange={(event) => setShares(event.target.value)}/></label>
          {pickedQuote && <div className="order-quote"><div><span>Latest available</span><b>{currency(pickedQuote.price, pickedQuote.currency)}</b></div><ChangeTag value={pickedQuote.changePercent}/></div>}
          {symbol && <p className="muted order-holding">Current virtual holding: {n(myShares, 4)} shares</p>}
          <div className="order-summary"><span>Estimated order value</span><b>{currency(estimated, pickedQuote?.currency ?? marketCurrency)}</b></div>
          <button className={`primary-button trade-submit ${side === 'SELL' ? 'sell-order' : ''}`} disabled={!symbol || !Number(shares) || act.isPending}>
            {act.isPending ? 'Processing paper order…' : `${side === 'BUY' ? 'Buy' : 'Sell'} ${symbol || 'stock'}`}
          </button>
        </form>
        <ErrorText error={act.error ?? account.error ?? quote.error}/>
        {act.isSuccess && <div className="success-note">Paper trade saved successfully.</div>}
        <p className="panel-disclaimer">Market orders use the latest price returned by the configured provider. Slippage and brokerage fees are not simulated.</p>
      </Panel>
      <Panel title="Current holdings" extra={<span className="market-chip">{activeAccount?.market === 'IN' ? 'INR account' : 'USD account'}</span>}>
        <Table head={['Company', 'Shares', 'Avg. cost', 'Last price', 'Unrealized P&amp;L']} empty="No paper holdings yet. Place a buy order to get started." rows={holdings.map((holding) => [<span className="stock-cell"><span className="ticker-logo">{holding.symbol[0]}</span><span><b>{holding.symbol}</b><small>{holding.companyName}</small></span></span>, n(holding.shares, 4), currency(holding.averagePrice, activeAccount.currency), currency(holding.price, activeAccount.currency), <span className={holding.unrealizedPnl >= 0 ? 'positive-text' : 'negative-text'}>{currency(holding.unrealizedPnl, activeAccount.currency)}</span>])}/>
      </Panel>
    </div>
    <Panel title="Recent paper transactions" extra={<span className="muted-label">Latest 100 recorded</span>}>
      {history.isPending ? <Skeleton rows={4}/> : <Table head={['Time', 'Company', 'Side', 'Shares', 'Execution price', 'Total', 'Realized P&L']} empty="Your paper trade history will show here." rows={transactions.map((item) => [new Date(item.createdAt).toLocaleString(), <span className="stock-cell"><b>{item.symbol}</b><small>{item.companyName}</small></span>, <span className={`side-label ${item.side.toLowerCase()}`}>{item.side}</span>, n(item.shares, 4), currency(item.price, item.currency), currency(item.total, item.currency), currency(item.realizedPnl, item.currency)])}/>}
    </Panel>
  </>;
}
