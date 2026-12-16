import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Search, Star, StarOff } from 'lucide-react';
import { currency, useAct, useGet } from '../api';
import { ErrorText, Panel, Table } from '../ui';
import { ChangeTag, PageHeading, SourceBadge, Skeleton, formatVolume } from '../components/MarketUI';
export default function Market() {
    const [search, setSearch] = useState('');
    const [market, setMarket] = useState('');
    const [exchange, setExchange] = useState('');
    const params = new URLSearchParams();
    if (search.trim())
        params.set('q', search.trim());
    if (market)
        params.set('market', market);
    if (exchange)
        params.set('exchange', exchange);
    const stocks = useGet(`/market/search?${params.toString()}`, 30000);
    const watchlist = useGet('/watchlist', 30000);
    const act = useAct();
    const watched = new Map((watchlist.data ?? []).map((item) => [item.symbol, item]));
    const exchanges = market === 'IN' ? ['NSE'] : market === 'US' ? ['NASDAQ', 'NYSE'] : ['NSE', 'NASDAQ', 'NYSE'];
    return <>
    <PageHeading eyebrow="NSE · NASDAQ · NYSE" title="Market explorer" description="Find listed equities and inspect the latest available quote and historical context." action={<span className="muted count-note">{stocks.data?.total ?? '—'} tracked tickers</span>}/>
    <div className="filter-bar">
      <label className="search-field"><Search size={16}/><input aria-label="Search stocks" placeholder="Search symbol, company, or sector" value={search} onChange={(event) => setSearch(event.target.value)}/></label>
      <select value={market} onChange={(event) => { setMarket(event.target.value); setExchange(''); }} aria-label="Filter by market"><option value="">All markets</option><option value="IN">India</option><option value="US">United States</option></select>
      <select value={exchange} onChange={(event) => setExchange(event.target.value)} aria-label="Filter by exchange"><option value="">All exchanges</option>{exchanges.map((name) => <option key={name}>{name}</option>)}</select>
      <SourceBadge source={stocks.data?.items?.[0]?.source ?? 'Waiting for provider'}/>
    </div>
    <Panel className="market-table-panel">
      <ErrorText error={stocks.error ?? watchlist.error ?? act.error}/>
      {stocks.isPending ? <Skeleton rows={8}/> : <Table head={['Company', 'Market', 'Last price', 'Day change', 'Open / high / low', 'Volume', 'Watch']} empty="No supported equities match those filters. Try another company or exchange." rows={(stocks.data?.items ?? []).map((item) => {
                const saved = watched.get(item.symbol);
                return [
                    <Link className="stock-cell" to={`/stocks/${item.symbol}`}><span className={`ticker-logo ${item.market === 'IN' ? 'indian-logo' : ''}`}>{item.symbol[0]}</span><span><b>{item.symbol}</b><small>{item.name}</small></span></Link>,
                    <span className="market-chip">{item.exchange}</span>, <b>{currency(item.price, item.currency)}</b>, <ChangeTag value={item.changePercent}/>,
                    <span className="ohlc-cell"><b>{currency(item.open, item.currency)}</b><small>H {currency(item.high, item.currency)} · L {currency(item.low, item.currency)}</small></span>,
                    formatVolume(item.volume),
                    <button className={`watch-button ${saved ? 'watching' : ''}`} aria-label={saved ? `Remove ${item.symbol} from watchlist` : `Add ${item.symbol} to watchlist`} title={saved ? 'Remove from watchlist' : 'Add to watchlist'} onClick={() => saved ? act.mutate([`/watchlist/${saved.id}`, 'DELETE']) : act.mutate(['/watchlist', 'POST', { symbol: item.symbol }])}>
              {saved ? <Star size={16} fill="currentColor"/> : <StarOff size={16}/>}
            </button>,
                ];
            })}/>}
      <div className="table-foot"><span>Prices reflect the provider's latest available quote.</span><Link to="/insights">Explore AI analysis <ArrowUpRight size={14}/></Link></div>
    </Panel>
    <p className="footnote">Exchange coverage and update frequency depend on your Twelve Data subscription. Delayed, historical, and demo prices are labeled in the app.</p>
  </>;
}
