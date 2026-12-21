import React, { useState } from 'react';
import { api } from '../api.js';
import { useSession } from '../session.js';
import { useToast } from '../ui.jsx';
import { MyHR } from './HR.jsx';

export default function Account() {
  const { user, signOut } = useSession();
  const [v, setV] = useState({ current: '', new: '', again: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }));

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Your account</h1>
          <p className="muted">{user.name} · {user.email} · {user.role === 'admin' ? 'Super admin' : user.role_name || 'Team member'}</p>
        </div>
        <div className="tools"><button className="btn ghost" onClick={signOut}>Sign out</button></div>
      </header>

      <MyHR />

      <form className="card narrow" onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        if (v.new !== v.again) { setError('The new passwords don’t match.'); return; }
        setBusy(true);
        try {
          await api('me/password', { method: 'POST', body: { current: v.current, new: v.new } });
          setV({ current: '', new: '', again: '' });
          toast('Password changed.');
        } catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <h2>Change password</h2>
        <label className="field"><span>Current password</span><input id="pw-current" type="password" autoComplete="current-password" value={v.current} onChange={set('current')} required /></label>
        <label className="field"><span>New password <small>(at least 10 characters)</small></span><input id="pw-new" type="password" autoComplete="new-password" minLength={10} value={v.new} onChange={set('new')} required /></label>
        <label className="field"><span>New password again</span><input id="pw-again" type="password" autoComplete="new-password" value={v.again} onChange={set('again')} required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="actions"><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
      </form>
    </>
  );
}
