import { useState } from 'react';
import { ArrowLeftRight, Plus, Sparkles, X } from 'lucide-react';
import { api, currency, n, useGet } from '../api';
import { ErrorText, Panel, Table } from '../ui';
import { PageHeading, SignalTag, SourceBadge } from '../components/MarketUI';
export default function Compare() {
    const stocks = useGet('/market/search', 60000);
    const [symbols, setSymbols] = useState(['AAPL', 'MSFT']);
    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const options = stocks.data?.items ?? [];
    const setSymbol = (index, next) => setSymbols((current) => current.map((symbol, i) => i === index ? next : symbol));
    const addTicker = () => { if (symbols.length < 4)
        setSymbols((current) => [...current, options.find((item) => !current.includes(item.symbol))?.symbol ?? '']); };
    const removeTicker = (index) => setSymbols((current) => current.filter((_, i) => i !== index));
    const compare = async () => {
        setLoading(true);
        setError(null);
        try {
            setResult(await api('/ai/compare', 'POST', { symbols }));
        }
        catch (reason) {
            setError(reason);
        }
        finally {
            setLoading(false);
        }
    };
    const metrics = result?.stocks ?? [];
    return <>
    <PageHeading eyebrow="RELATIVE PERFORMANCE · SAME HISTORICAL WINDOW" title="Compare stocks" description="Compare retrieved historical returns and technical indicators. Prices stay in their original market currency."/>
    <Panel title="Choose companies" extra={<span className="muted-label">2–4 symbols</span>}>
      <div className="compare-picker">{symbols.map((symbol, index) => <div className="compare-select" key={index}><span className="compare-number">0{index + 1}</span><select value={symbol} onChange={(event) => setSymbol(index, event.target.value)} aria-label={`Comparison stock ${index + 1}`}>
        {options.map((item) => <option key={item.symbol} value={item.symbol} disabled={symbols.includes(item.symbol) && item.symbol !== symbol}>{item.symbol} · {item.name} ({item.market})</option>)}
      </select>{symbols.length > 2 && <button className="icon-button" onClick={() => removeTicker(index)} aria-label={`Remove ${symbol}`}><X size={15}/></button>}</div>)}
        {symbols.length < 4 && <button className="add-compare" onClick={addTicker}><Plus size={15}/> Add company</button>}
        <button className="ai-button compare-submit" onClick={compare} disabled={loading || new Set(symbols).size !== symbols.length}>{loading ? 'Comparing retrieved data…' : <><ArrowLeftRight size={15}/> Compare with AI summary</>}</button>
      </div>
      <ErrorText error={error}/>
    </Panel>
    {result && <>
      <div className="compare-summary"><div><span className="ai-label"><Sparkles size={13}/> COMPARISON SUMMARY · {result.provider}</span><p>{result.summary}</p><small>{result.limitation}</small></div><SourceBadge source={[...new Set(metrics.map((item) => item.source))].join(' · ')}/></div>
      <Panel title="Performance and indicator comparison" extra={<span className="muted-label">Latest available quote · 3M sample</span>}>
        <Table head={['Measure', ...metrics.map((item) => `${item.symbol} · ${item.market}`)]} empty="Select at least two stocks to compare." rows={[
                ['Company', ...metrics.map((item) => item.company)],
                ['Latest price', ...metrics.map((item) => currency(item.price, item.currency))],
                ['Change · latest session', ...metrics.map((item) => <span className={item.dailyChangePercent >= 0 ? 'positive-text' : 'negative-text'}>{item.dailyChangePercent >= 0 ? '+' : ''}{n(item.dailyChangePercent)}%</span>)],
                ['Return · visible history', ...metrics.map((item) => <span className={item.returnFromFirstBarPercent >= 0 ? 'positive-text' : 'negative-text'}>{item.returnFromFirstBarPercent >= 0 ? '+' : ''}{n(item.returnFromFirstBarPercent)}%</span>)],
                ['Technical snapshot', ...metrics.map((item) => <SignalTag signal={item.signal}/>)],
                ['RSI · 14', ...metrics.map((item) => n(item.rsi, 1))],
                ['MACD histogram', ...metrics.map((item) => n(item.macd.histogram, 3))],
                ['Annualized volatility', ...metrics.map((item) => `${n(item.volatility, 1)}%`)],
                ['Quote source', ...metrics.map((item) => <SourceBadge source={item.source}/>)],
            ]}/>
      </Panel>
    </>}
    {!result && <div className="compare-empty"><ArrowLeftRight size={25}/><b>Look at the same window from different angles</b><p>Choose two to four stocks to compare three-month performance and technical context.</p></div>}
  </>;
}
