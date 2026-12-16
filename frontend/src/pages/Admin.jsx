import { useState } from 'react';
import { Activity, Database, RefreshCw, Shield } from 'lucide-react';
import { useAct, useGet } from '../api';
import { ErrorText, Panel, Table } from '../ui';
import { PageHeading, Skeleton, StatCard } from '../components/MarketUI';
export default function Admin() {
    const [tab, setTab] = useState('users');
    const users = useGet('/admin/users', 30000);
    const symbols = useGet('/admin/symbols', 60000);
    const stats = useGet('/admin/statistics', 30000);
    const health = useGet('/health', 30000);
    const act = useAct();
    const provider = stats.data?.marketProvider;
    const update = (id, patch) => act.mutate([`/admin/users/${id}`, 'PATCH', patch]);
    return <>
    <PageHeading eyebrow="ROLE-RESTRICTED TO ADMINS" title="Admin console" description="Monitor project accounts and provider configuration from one place." action={<button className="secondary-button" onClick={() => { users.refetch(); stats.refetch(); health.refetch(); }}><RefreshCw size={14}/> Refresh status</button>}/>
    {stats.isPending ? <div className="stat-grid"><Skeleton rows={4}/></div> : <div className="stat-grid compact-stats">
      <StatCard label="Registered accounts" value={stats.data?.users ?? 0} note="MongoDB user records" icon={<Shield size={16}/>}/>
      <StatCard label="Paper transactions" value={stats.data?.transactions ?? 0} note="No real broker orders" icon={<Activity size={16}/>}/>
      <StatCard label="Supported equities" value={stats.data?.supportedStocks ?? 0} note={`${stats.data?.supportedIndexes ?? 0} benchmark indices`} icon={<Database size={16}/>}/>
      <StatCard label="Market data" value={provider?.provider ?? 'Checking'} note={provider?.mode ?? 'Provider status'} icon={<Activity size={16}/>}/>
    </div>}
    <Panel className="admin-health-panel" title="Provider and application health">
      <div className="admin-health-grid"><div className="health-row"><span className="health-icon"><Database size={17}/></span><span><b>MongoDB</b><small>Application database connection</small></span><strong className="health-ok"><i />{health.data?.database ?? 'checking'}</strong></div>
        <div className="health-row"><span className="health-icon"><Activity size={17}/></span><span><b>Market provider</b><small>Twelve Data primary · Yahoo Finance fallback</small></span><strong className={provider?.configured ? 'health-ok' : 'health-demo'}><i />{provider?.mode ?? 'checking'}</strong></div>
        <div className="health-row"><span className="health-icon"><Shield size={17}/></span><span><b>{stats.data?.aiProvider ?? 'AI provider'}</b><small>Analysis, comparison, and assistant · {stats.data?.aiModel ?? 'rules fallback'}</small></span><strong className={stats.data?.ai === 'configured' ? 'health-ok' : 'health-demo'}><i />{stats.data?.ai ?? 'checking'}</strong></div>
      </div><ErrorText error={stats.error ?? health.error}/>
    </Panel>
    <Panel title="Account and symbol management" extra={<div className="segmented"><button className={tab === 'users' ? 'selected' : ''} onClick={() => setTab('users')}>Users</button><button className={tab === 'health' ? 'selected' : ''} onClick={() => setTab('health')}>Platform & symbols</button></div>}>
      {tab === 'users' ? users.isPending ? <Skeleton rows={5}/> : <Table head={['User', 'Role', 'Status', 'Created', 'Actions']} empty="No user accounts have been registered." rows={(users.data ?? []).map((user) => [<span className="stock-cell"><span className="avatar">{user.name[0].toUpperCase()}</span><span><b>{user.name}</b><small>{user.email}</small></span></span>, <span className="market-chip">{user.role}</span>, <span className={`status-tag ${user.status}`}>{user.status}</span>, new Date(user.createdAt).toLocaleDateString(), <div className="admin-actions">
          <button className="text-button" onClick={() => update(user._id, { status: user.status === 'active' ? 'disabled' : 'active' })}>{user.status === 'active' ? 'Disable' : 'Enable'}</button>
          <button className="text-button" onClick={() => update(user._id, { role: user.role === 'admin' ? 'user' : 'admin' })}>{user.role === 'admin' ? 'Make user' : 'Make admin'}</button>
        </div>])}/> : <><div className="platform-list"><div><b>Data refresh</b><span>Quotes are cached and broadcast over Socket.IO every 20 seconds; REST polling remains enabled.</span></div><div><b>Analysis records</b><span>AI analysis, comparison, assistant, and news summary requests are saved to the AIAnalysis collection.</span></div></div>
        {symbols.isPending ? <Skeleton rows={5}/> : <Table head={['Symbol', 'Company', 'Market', 'Exchange', 'Status', 'Action']} empty="No symbols in the project catalog." rows={(symbols.data ?? []).map((item) => [<b>{item.symbol}</b>, item.name, item.market, item.exchange, <span className={`status-tag ${item.enabled ? 'active' : 'disabled'}`}>{item.enabled ? 'enabled' : 'disabled'}</span>, <button className="text-button" onClick={() => act.mutate([`/admin/symbols/${item.symbol}`, 'PATCH', { enabled: !item.enabled }])}>{item.enabled ? 'Disable' : 'Enable'}</button>])}/>}</>}
      <ErrorText error={users.error ?? symbols.error ?? act.error}/>
    </Panel>
    <p className="footnote">The first registered user becomes the project administrator unless ADMIN_EMAIL is configured. Admin APIs also validate the user's role on the server.</p>
  </>;
}
