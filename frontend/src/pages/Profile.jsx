import { useEffect, useState } from 'react';
import { KeyRound, Mail, ShieldCheck, UserRound } from 'lucide-react';
import { currency, useAct, useGet } from '../api';
import { ErrorText, Panel } from '../ui';
import { PageHeading, Skeleton } from '../components/MarketUI';
import { useAuth } from '../contexts/AuthContext';
export default function Profile() {
    const user = useAuth();
    const [name, setName] = useState(user?.name ?? '');
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const accounts = useGet('/trading/accounts');
    const profileAction = useAct();
    const passwordAction = useAct();
    useEffect(() => setName(user?.name ?? ''), [user?.name]);
    const saveProfile = (event) => { event.preventDefault(); profileAction.mutate(['/profile', 'PATCH', { name }]); };
    const savePassword = (event) => {
        event.preventDefault();
        passwordAction.mutate(['/auth/password', 'PUT', { currentPassword, newPassword }], { onSuccess: () => { setCurrentPassword(''); setNewPassword(''); } });
    };
    return <>
    <PageHeading eyebrow="YOUR ACCOUNT · SECURE PROFILE" title="Profile & settings" description="Manage your StockSense login and review the project accounts attached to your profile."/>
    <div className="profile-layout">
      <Panel title="Personal profile">
        <div className="profile-identity"><span className="profile-avatar">{String(user?.name ?? 'U').slice(0, 1).toUpperCase()}</span><span><b>{user?.name}</b><small>{user?.role === 'admin' ? 'Administrator' : 'Investor account'}</small></span></div>
        <form className="settings-form" onSubmit={saveProfile}><label>Full name<input value={name} onChange={(event) => setName(event.target.value)} required minLength={2} maxLength={60}/></label><label>Email address<input value={user?.email ?? ''} readOnly/></label>
          <ErrorText error={profileAction.error}/>{profileAction.isSuccess && <p className="success-note">Profile updated.</p>}<button className="primary-button" disabled={!name.trim() || profileAction.isPending}>Save profile</button></form>
      </Panel>
      <Panel title="Change password" extra={<KeyRound size={16} className="muted-icon"/>}>
        <form className="settings-form" onSubmit={savePassword}><label>Current password<input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} required/></label><label>New password<input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} required minLength={8} maxLength={72}/></label>
          <p className="muted">Use at least 8 characters. Passwords are stored as bcrypt hashes.</p><ErrorText error={passwordAction.error}/>{passwordAction.isSuccess && <p className="success-note">Password changed successfully.</p>}<button className="secondary-button" disabled={passwordAction.isPending}>Update password</button></form>
      </Panel>
      <Panel title="Virtual market accounts" className="profile-accounts">
        {accounts.isPending ? <Skeleton rows={2}/> : (accounts.data ?? []).map((account) => <div className="profile-account" key={account.market}><span className="market-chip">{account.market === 'IN' ? 'INR · NSE' : 'USD · US'}</span><span><b>{currency(account.startingCash, account.currency)}</b><small>Starting paper balance</small></span><span><b>{currency(account.cash, account.currency)}</b><small>Cash remaining</small></span></div>)}
        <p className="panel-disclaimer">These balances are virtual and stored separately by market. They are not real funds and cannot be withdrawn.</p>
      </Panel>
      <Panel title="Security & data" className="security-panel"><div className="security-row"><ShieldCheck size={18}/><span><b>Protected session</b><small>Signed JWT in an HttpOnly cookie</small></span></div><div className="security-row"><Mail size={18}/><span><b>Password reset</b><small>Reset flow is available from the sign-in screen. In local demo mode the reset token is shown in the UI.</small></span></div><div className="security-row"><UserRound size={18}/><span><b>Role</b><small>{user?.role === 'admin' ? 'Admin routes are enabled for this first project account.' : 'Standard user permissions.'}</small></span></div></Panel>
    </div>
  </>;
}
