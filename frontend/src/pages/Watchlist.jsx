import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Plus, Star, Trash2 } from 'lucide-react';
import { currency, useAct, useGet } from '../api';
import { ErrorText, Panel, Table } from '../ui';
import { ChangeTag, PageHeading, Skeleton } from '../components/MarketUI';
export default function Watchlist() {
    const list = useGet('/watchlist', 30000);
    const [symbol, setSymbol] = useState('');
    const suggestions = useGet(`/market/search?q=${encodeURIComponent(symbol.trim())}`);
    const act = useAct();
    const items = list.data ?? [];
    const groups = useMemo(() => ({ IN: items.filter((item) => item.market === 'IN'), US: items.filter((item) => item.market === 'US') }), [items]);
    const add = (event) => {
        event.preventDefault();
        if (!symbol.trim())
            return;
        act.mutate(['/watchlist', 'POST', { symbol: symbol.toUpperCase().trim() }], { onSuccess: () => setSymbol('') });
    };
    return <>
    <PageHeading eyebrow="PERSONAL MARKET RADAR" title="Your watchlist" description="Keep an eye on the companies you follow across Indian and US markets." action={<span className="watch-count"><Star size={14}/> {items.length} tracked</span>}/>
    <Panel className="watch-add-panel">
      <form className="watch-add-form" onSubmit={add}>
        <div><b>Add a ticker</b><span className="muted">Supported NSE, NASDAQ and NYSE symbols</span></div>
        <div className="watch-add-input"><input list="watch-suggestions" placeholder="Try AAPL, RELIANCE or TCS" value={symbol} onChange={(event) => setSymbol(event.target.value)}/>
          <datalist id="watch-suggestions">{(suggestions.data?.items ?? []).map((item) => <option key={item.symbol} value={item.symbol}>{item.name}</option>)}</datalist>
          <button className="primary-button" disabled={!symbol.trim() || act.isPending}><Plus size={15}/> Add stock</button></div>
      </form>
      <ErrorText error={act.error ?? suggestions.error}/>
    </Panel>
    {list.isPending ? <div className="split-grid"><Skeleton rows={6}/><Skeleton rows={6}/></div> : <div className="split-grid">
      {['IN', 'US'].map((market) => <Panel key={market} title={market === 'IN' ? 'India · NSE' : 'United States · NASDAQ / NYSE'} extra={<span className="market-chip">{groups[market].length} stocks</span>}>
        <Table head={['Company', 'Last price', 'Day change', 'Exchange', '']} empty={market === 'IN' ? 'Add NSE companies to follow here.' : 'Add US equities to follow here.'} rows={groups[market].map((item) => [
                    <Link className="stock-cell" to={`/stocks/${item.symbol}`}><span className={`ticker-logo ${market === 'IN' ? 'indian-logo' : ''}`}>{item.symbol[0]}</span><span><b>{item.symbol}</b><small>{item.quote?.name}</small></span></Link>,
                    currency(item.quote?.price ?? 0, item.quote?.currency ?? (market === 'IN' ? 'INR' : 'USD')),
                    <ChangeTag value={item.quote?.changePercent ?? 0}/>, <span className="market-chip">{item.quote?.exchange}</span>,
                    <button className="watch-button remove-watch" aria-label={`Remove ${item.symbol}`} title="Remove from watchlist" onClick={() => act.mutate([`/watchlist/${item.id}`, 'DELETE'])}><Trash2 size={15}/></button>,
                ])}/>
      </Panel>)}
    </div>}
    <div className="watchlist-note"><Star size={15}/><span>Quotes refresh periodically. Provider delays and demo status are shown alongside market data.</span><Link to="/markets">Find more stocks <ArrowRight size={13}/></Link></div>
  </>;
}
