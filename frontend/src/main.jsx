import { lazy, StrictMode, Suspense, useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Activity, BarChart3, BriefcaseBusiness, ChartNoAxesCombined, Compass, LogOut, Newspaper, Shield, Sparkles, Star, UserRound, MessagesSquare } from 'lucide-react';
import { Toaster } from 'react-hot-toast';
import { useAct, useGet } from './api';
import { AuthProvider } from './contexts/AuthContext';
import { getMarketSocket } from './marketSocket';
import Auth from './pages/Auth';
import './style.css';
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Market = lazy(() => import('./pages/Market'));
const StockDetail = lazy(() => import('./pages/StockDetail'));
const Watchlist = lazy(() => import('./pages/Watchlist'));
const Portfolio = lazy(() => import('./pages/Portfolio'));
const PaperTrade = lazy(() => import('./pages/PaperTrade'));
const Insights = lazy(() => import('./pages/Insights'));
const Assistant = lazy(() => import('./pages/Assistant'));
const Compare = lazy(() => import('./pages/Compare'));
const NewsPage = lazy(() => import('./pages/News'));
const Risk = lazy(() => import('./pages/Risk'));
const Profile = lazy(() => import('./pages/Profile'));
const Admin = lazy(() => import('./pages/Admin'));
const baseLinks = [
    { to: '/', label: 'Dashboard', icon: BarChart3, section: 'OVERVIEW' },
    { to: '/markets', label: 'Market explorer', icon: Compass, section: 'MARKETS' },
    { to: '/watchlist', label: 'Watchlist', icon: Star, section: 'MARKETS' },
    { to: '/compare', label: 'Compare stocks', icon: ChartNoAxesCombined, section: 'MARKETS' },
    { to: '/insights', label: 'AI intelligence', icon: Sparkles, section: 'RESEARCH', tag: 'AI' },
    { to: '/assistant', label: 'AI assistant', icon: MessagesSquare, section: 'RESEARCH' },
    { to: '/news', label: 'News intelligence', icon: Newspaper, section: 'RESEARCH' },
    { to: '/paper-trading', label: 'Paper trading', icon: Activity, section: 'INVEST & LEARN' },
    { to: '/portfolio', label: 'My portfolio', icon: BriefcaseBusiness, section: 'INVEST & LEARN' },
    { to: '/risk', label: 'Risk analyzer', icon: Shield, section: 'INVEST & LEARN' },
    { to: '/profile', label: 'Profile & settings', icon: UserRound, section: 'ACCOUNT' },
];
function App() {
    const me = useGet('/auth/me');
    if (me.isPending)
        return <div className="loading-screen"><span className="brand-mark">S</span><p>Loading StockSense…</p></div>;
    if (me.isError || !me.data)
        return <Auth />;
    return <AuthProvider user={me.data}><Shell user={me.data}/></AuthProvider>;
}
function Shell({ user }) {
    const health = useGet('/health', 30000);
    const logout = useAct();
    const queryClient = useQueryClient();
    const route = useLocation();
    const navigate = useNavigate();
    const pageTitle = [...baseLinks, { to: '/admin', label: 'Admin console' }].find((item) => item.to === route.pathname)?.label
        ?? (route.pathname.startsWith('/stocks/') ? 'Stock overview' : 'StockSense AI');
    const mode = health.data?.market?.mode ?? '';
    const status = mode === 'demo' ? 'Demo feed' : mode.includes('demo fallback') ? 'Fallback feed' : 'Provider feed';
    const links = user.role === 'admin' ? [...baseLinks, { to: '/admin', label: 'Admin console', icon: Shield, section: 'ADMIN' }] : baseLinks;
    useEffect(() => {
        const socket = getMarketSocket();
        const subscribe = () => socket.emit('market:subscribe');
        const refreshQuotes = () => {
            queryClient.invalidateQueries({ predicate: (query) => {
                    const key = String(query.queryKey[0] ?? '');
                    return key.startsWith('/market/') || key.startsWith('/watchlist') || key.startsWith('/portfolio');
                } });
        };
        socket.on('connect', subscribe);
        socket.on('market:update', refreshQuotes);
        return () => {
            socket.off('connect', subscribe);
            socket.off('market:update', refreshQuotes);
        };
    }, [queryClient]);
    return (<div className="app-shell">
      <aside className="sidebar">
        <a href="/" className="brand"><span className="brand-mark">S</span><span>Stock<span className="brand-accent">Sense</span><small>AI MARKET INTELLIGENCE</small></span></a>
        <div className="nav-groups">
          {['OVERVIEW', 'MARKETS', 'RESEARCH', 'INVEST & LEARN', 'ACCOUNT', 'ADMIN'].map((section) => {
            const items = links.filter((link) => link.section === section);
            if (!items.length)
                return null;
            return <div className="nav-group" key={section}><div className="nav-label">{section}</div>
              {items.map(({ to, label, icon: Icon, tag }) => <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `side-link${isActive ? ' active' : ''}`}>
                <Icon size={17} strokeWidth={1.8}/><span>{label}</span>{tag && <i className="ai-tag">{tag}</i>}
              </NavLink>)}
            </div>;
        })}
        </div>
        <div className="sidebar-bottom">
          <div className="market-mini"><span className="pulse-dot"/><span>{status}</span><span className="mini-region">IN · US</span></div>
          <div className="sidebar-user">
            <span className="avatar">{String(user.name || user.email).slice(0, 1).toUpperCase()}</span>
            <span className="user-label"><b>{user.name}</b><small>{user.role === 'admin' ? 'Project administrator' : 'Investor workspace'}</small></span>
            <button className="icon-button logout" aria-label="Log out" title="Log out" onClick={() => logout.mutate(['/auth/logout'], { onSuccess: () => window.location.assign('/') })}>
              <LogOut size={16}/>
            </button>
          </div>
        </div>
      </aside>
      <section className="main-column">
        <header className="topbar">
          <div className="breadcrumbs"><span>StockSense</span><span className="crumb-slash">/</span><b>{pageTitle}</b></div>
          <div className="top-actions">
            <button className="top-search" onClick={() => navigate('/markets')}><span className="search-glyph">⌕</span><span>Search markets or stocks</span><kbd>/</kbd></button>
            <span className="top-divider"/>
            <span className="provider-indicator"><span className="pulse-dot"/>{status}</span>
            <span className="top-date">{new Date().toLocaleDateString('en-IN', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
            <span className="avatar avatar-small">{String(user.name || user.email).slice(0, 1).toUpperCase()}</span>
          </div>
        </header>
        <main className="page-content">
          <Suspense fallback={<div className="route-loading"><span className="pulse-dot"/>Loading workspace…</div>}>
            <Routes>
              <Route path="/" element={<Dashboard />}/>
              <Route path="/markets" element={<Market />}/>
              <Route path="/stocks/:symbol" element={<StockDetail />}/>
              <Route path="/watchlist" element={<Watchlist />}/>
              <Route path="/portfolio" element={<Portfolio />}/>
              <Route path="/paper-trading" element={<PaperTrade />}/>
              <Route path="/insights" element={<Insights />}/>
              <Route path="/assistant" element={<Assistant />}/>
              <Route path="/compare" element={<Compare />}/>
              <Route path="/news" element={<NewsPage />}/>
              <Route path="/risk" element={<Risk />}/>
              <Route path="/profile" element={<Profile />}/>
              {user.role === 'admin' && <Route path="/admin" element={<Admin />}/>}
              <Route path="*" element={<Dashboard />}/>
            </Routes>
          </Suspense>
          <footer className="app-footer"><span>StockSense AI · MCA end-semester project</span><span>Market insights are informational, not investment advice.</span></footer>
        </main>
      </section>
      <Toaster position="top-right" toastOptions={{ duration: 3500, style: { background: '#14212a', color: '#edf4f5', border: '1px solid #263b45' } }}/>
    </div>);
}
const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10000 } } });
createRoot(document.getElementById('root')).render(<StrictMode><QueryClientProvider client={client}><BrowserRouter><App /></BrowserRouter></QueryClientProvider></StrictMode>);
