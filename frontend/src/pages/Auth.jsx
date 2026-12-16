import { useState } from 'react';
import { ArrowRight, BarChart3, ShieldCheck, Sparkles } from 'lucide-react';
import { useAct } from '../api';
import { ErrorText } from '../ui';
export default function Auth() {
    const [mode, setMode] = useState('login');
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [token, setToken] = useState('');
    const act = useAct();
    const submit = (event) => {
        event.preventDefault();
        if (mode === 'forgot')
            act.mutate(['/auth/forgot-password', 'POST', { email }]);
        else if (mode === 'reset')
            act.mutate(['/auth/reset-password', 'POST', { token, password }]);
        else
            act.mutate([`/auth/${mode}`, 'POST', mode === 'register' ? { name, email, password } : { email, password }]);
    };
    const title = mode === 'login' ? 'Welcome back' : mode === 'register' ? 'Create your account' : mode === 'forgot' ? 'Reset your password' : 'Choose a new password';
    return (<div className="auth-page">
      <section className="auth-promo">
        <div className="brand"><span className="brand-mark">S</span><span>Stock<span className="brand-accent">Sense</span><small>AI MARKET INTELLIGENCE</small></span></div>
        <div className="promo-copy">
          <span className="eyebrow"><Sparkles size={14}/> MARKET CLARITY, BUILT FOR YOU</span>
          <h1>Read the market.<br /><em>Know your next move.</em></h1>
          <p>Explore Indian and US equities, understand the indicators behind every insight, and practice with virtual money.</p>
          <div className="promo-points"><span><BarChart3 size={16}/> Markets at a glance</span><span><ShieldCheck size={16}/> Safe paper trading</span></div>
        </div>
        <div className="promo-foot"><span className="pulse-dot"/> Educational market workspace <span>·</span> No real orders</div>
      </section>
      <section className="auth-side">
        <div className="auth-card">
          <span className="auth-kicker">STOCKSENSE AI</span>
          <h2>{title}</h2>
          <p className="muted">{mode === 'login' ? 'Sign in to your market workspace.' : mode === 'register' ? 'Your first account is set up as the project admin.' : 'We will create a short-lived reset token for your account.'}</p>
          <form onSubmit={submit} className="auth-form">
            {mode === 'register' && <label>Full name<input autoComplete="name" required minLength={2} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Aisha Sharma"/></label>}
            {mode === 'reset' && <label>Reset token<input required minLength={20} value={token} onChange={(event) => setToken(event.target.value)} placeholder="Paste your reset token"/></label>}
            {mode !== 'reset' && <label>Email address<input autoComplete="email" type="email" required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com"/></label>}
            {mode !== 'forgot' && <label>{mode === 'reset' ? 'New password' : 'Password'}<input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} type="password" required minLength={8} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters"/></label>}
            {mode === 'login' && <button type="button" className="text-button forgot-link" onClick={() => { setMode('forgot'); act.reset(); }}>Forgot password?</button>}
            <ErrorText error={act.error}/>
            {act.data?.message && <p className="success-note">{act.data.message}</p>}
            {act.data?.demoResetToken && <button type="button" className="token-note" onClick={() => { setToken(act.data.demoResetToken); setMode('reset'); }}>Use development reset token <ArrowRight size={14}/></button>}
            <button className="primary-button auth-submit" disabled={act.isPending}>{act.isPending ? 'Please wait…' : mode === 'login' ? 'Sign in' : mode === 'register' ? 'Create account' : mode === 'forgot' ? 'Create reset token' : 'Reset password'}<ArrowRight size={16}/></button>
          </form>
          <p className="auth-switch">
            {mode === 'login' ? <>New to StockSense? <button onClick={() => { setMode('register'); act.reset(); }}>Create an account</button></>
            : mode === 'register' ? <>Already registered? <button onClick={() => { setMode('login'); act.reset(); }}>Sign in</button></>
                : <><button onClick={() => { setMode('login'); act.reset(); }}>Back to sign in</button></>}
          </p>
          <p className="auth-disclaimer">Market data may be delayed or labeled demo. Insights are informational only.</p>
        </div>
      </section>
    </div>);
}
