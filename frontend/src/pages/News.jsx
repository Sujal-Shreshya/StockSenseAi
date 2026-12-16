import { useState } from 'react';
import { ExternalLink, FileText, Newspaper, Sparkles } from 'lucide-react';
import { api, useGet } from '../api';
import { ErrorText, Panel } from '../ui';
import { EmptyState, PageHeading, Skeleton } from '../components/MarketUI';
export default function NewsPage() {
    const [market, setMarket] = useState('');
    const [symbol, setSymbol] = useState('');
    const [summaries, setSummaries] = useState({});
    const [summaryError, setSummaryError] = useState(null);
    const params = new URLSearchParams();
    if (market)
        params.set('market', market);
    if (symbol)
        params.set('symbol', symbol);
    const news = useGet(`/news?${params.toString()}`, 60000);
    const stocks = useGet(`/market/search?market=${market}`);
    const summarize = async (article) => {
        setSummaryError(null);
        try {
            const result = await api('/news/summarize', 'POST', { article });
            setSummaries((current) => ({ ...current, [article.url]: result }));
        }
        catch (error) {
            setSummaryError(error);
        }
    };
    return <>
    <PageHeading eyebrow="HEADLINES FROM PROVIDER SOURCES" title="Financial news" description="Browse linked market headlines. StockSense does not create article titles or invent news." action={<span className="muted-label"><Newspaper size={14}/> Source links open the publisher</span>}/>
    <div className="news-filters"><select value={market} onChange={(event) => { setMarket(event.target.value); setSymbol(''); }} aria-label="Filter news market"><option value="">All market coverage</option><option value="IN">Indian markets</option><option value="US">US markets</option></select><select value={symbol} onChange={(event) => setSymbol(event.target.value)} aria-label="Filter news by stock"><option value="">All headlines</option>{(stocks.data?.items ?? []).map((item) => <option value={item.symbol} key={item.symbol}>{item.symbol} · {item.name}</option>)}</select><span className="muted-label">Headlines and publication dates are supplied by the linked news source.</span></div>
    <ErrorText error={news.error ?? summaryError}/>
    {news.isPending ? <Skeleton rows={6}/> : news.data?.length ? <div className="news-grid">{news.data.map((article) => <Panel className="news-card" key={article.url}>
      <div className="news-card-top"><span className="news-source">{article.source}</span><span className={`sentiment-tag ${article.sentiment}`}>{article.sentiment} headline tone</span></div>
      <h2><a href={article.url} target="_blank" rel="noreferrer">{article.title} <ExternalLink size={14}/></a></h2>
      <span className="news-date">{new Date(article.publishedAt).toLocaleString()}</span>
      {article.summary && <p className="news-snippet">{article.summary}</p>}
      {summaries[article.url] ? <div className="news-ai-summary"><b><Sparkles size={13}/> Article summary · {summaries[article.url].provider}</b><p>{summaries[article.url].summary}</p><small>{summaries[article.url].limitation}</small></div>
                    : <button className="text-button summarize-button" onClick={() => summarize(article)}><FileText size={14}/> Summarize with AI</button>}
    </Panel>)}</div> : <Panel><EmptyState title="No verified headlines are available right now" detail="The news provider returned no articles for this filter. Try another market or come back later."/></Panel>}
    <p className="footnote">Headline tone is a simple word-based label, not a measured prediction of price impact. AI summaries use only the title and abstract returned by the provider.</p>
  </>;
}
