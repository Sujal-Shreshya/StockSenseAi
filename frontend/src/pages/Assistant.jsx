import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowUp, Bot, CircleHelp, Sparkles, UserRound } from 'lucide-react';
import { api, useGet } from '../api';
import { ErrorText, Panel } from '../ui';
import { PageHeading, SourceBadge } from '../components/MarketUI';
export default function Assistant() {
    const [params] = useSearchParams();
    const [symbol, setSymbol] = useState(params.get('symbol') ?? 'NVDA');
    const [question, setQuestion] = useState('');
    const [messages, setMessages] = useState([{ role: 'assistant', text: 'Ask me about a stock’s indicators, recent price context, or a market concept. I will use the selected ticker’s retrieved market snapshot and explain when the data cannot answer your question.' }]);
    const [sending, setSending] = useState(false);
    const [slowReply, setSlowReply] = useState(false);
    const [error, setError] = useState(null);
    const stocks = useGet('/market/search', 60000);
    const quote = useGet(`/market/quote/${symbol}`, 30000);
    const feed = useRef(null);
    useEffect(() => { feed.current?.scrollTo({ top: feed.current.scrollHeight, behavior: 'smooth' }); }, [messages, sending]);
    const send = async (event, preset) => {
        event?.preventDefault();
        const text = (preset ?? question).trim();
        if (!text || !symbol || sending)
            return;
        setMessages((current) => [...current, { role: 'user', text }]);
        setQuestion('');
        setError(null);
        setSending(true);
        setSlowReply(false);
        const slowReplyTimer = window.setTimeout(() => setSlowReply(true), 8000);
        try {
            const context = messages.slice(1).slice(-8).map(({ role, text: line }) => ({ role, text: line }));
            const result = await api('/ai/chat', 'POST', { symbol, message: text, history: context });
            setMessages((current) => [...current, { role: 'assistant', text: result.answer, provider: result.provider, source: result.source, updatedAt: result.updatedAt }]);
        }
        catch (reason) {
            setError(reason);
        }
        finally {
            window.clearTimeout(slowReplyTimer);
            setSlowReply(false);
            setSending(false);
        }
    };
    return <>
    <PageHeading eyebrow="ASK WITH MARKET CONTEXT" title="AI financial assistant" description="A plain-language way to explore the selected stock’s retrieved data and technical indicators."/>
    <div className="assistant-layout">
      <Panel className="chat-panel">
        <div className="chat-topline"><div><span className="assistant-orb"><Bot size={17}/></span><span><b>StockSense assistant</b><small>Gemini or OpenAI when configured · data-backed fallback</small></span></div>
          <label>Stock context<select value={symbol} onChange={(event) => setSymbol(event.target.value)}>{(stocks.data?.items ?? []).map((item) => <option key={item.symbol} value={item.symbol}>{item.symbol} · {item.name}</option>)}</select></label>
        </div>
        <div className="chat-context"><span className="ticker-logo">{symbol[0]}</span><span><b>{quote.data?.name ?? symbol}</b><small>{quote.data ? `Latest ${quote.data.currency} ${Number(quote.data.price).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : 'Loading selected stock quote'}</small></span><SourceBadge source={quote.data?.source} updatedAt={quote.data?.updatedAt}/></div>
        <div className="chat-feed" ref={feed}>
          {messages.map((message, index) => <div className={`chat-message ${message.role}`} key={index}><span className="chat-avatar">{message.role === 'assistant' ? <Bot size={15}/> : <UserRound size={15}/>}</span><div className="chat-bubble"><p>{message.text}</p>{message.source && <small>{message.provider} · {message.source}{message.updatedAt ? ` · ${new Date(message.updatedAt).toLocaleTimeString()}` : ''}</small>}</div></div>)}
          {sending && <div className="chat-message assistant"><span className="chat-avatar"><Bot size={15}/></span><div className="typing-dots"><i /><i /><i />{slowReply && <span>Gemini is taking longer. A data-backed fallback will appear if it does not respond.</span>}</div></div>}
        </div>
        <ErrorText error={error}/>
        <div className="prompt-suggestions"><span>Try asking</span>{['Explain RSI in simple terms', 'Why is this stock falling?', 'What are the main technical risks?'].map((prompt) => <button key={prompt} onClick={() => send(undefined, prompt)} disabled={sending}>{prompt}</button>)}</div>
        <form className="chat-compose" onSubmit={(event) => send(event)}><input aria-label="Ask a market question" placeholder={`Ask about ${symbol} or a market concept…`} value={question} onChange={(event) => setQuestion(event.target.value)} maxLength={1000}/><button aria-label="Send question" disabled={!question.trim() || sending}><ArrowUp size={18}/></button></form>
        <p className="chat-footnote"><CircleHelp size={13}/> Educational information only. The assistant cannot see news unless a verified article is provided.</p>
      </Panel>
      <div className="assistant-side">
        <Panel title="What the assistant can do"><ul className="capability-list"><li><Sparkles size={15}/><span>Explain RSI, MACD, and moving averages</span></li><li><Sparkles size={15}/><span>Summarize the selected stock’s actual quote snapshot</span></li><li><Sparkles size={15}/><span>Describe historical risks and recent price context</span></li><li><Sparkles size={15}/><span>Compare indicators in everyday language</span></li></ul></Panel>
        <Panel title="Data boundaries"><p className="muted">If there is no market/news evidence for a question, StockSense says so instead of guessing. Price moves alone do not establish why a stock changed.</p><p className="muted">Provider coverage, delays, and timestamps are shown with each answer.</p></Panel>
      </div>
    </div>
  </>;
}
