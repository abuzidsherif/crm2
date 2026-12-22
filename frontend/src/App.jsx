import React, { useCallback, useEffect, useState } from 'react';
import { api, setCsrf } from './api.js';
import { setCurrency, applyLists, COUNTRIES, CURRENCIES } from './format.js';
import { SessionCtx, allow, flag } from './session.js';
import { ToastProvider } from './ui.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Quotes, { QuoteDetail } from './pages/Quotes.jsx';
import Clients from './pages/Clients.jsx';
import ClientDetail from './pages/ClientDetail.jsx';
import Projects from './pages/Projects.jsx';
import ProjectDetail from './pages/ProjectDetail.jsx';
import Tasks from './pages/Tasks.jsx';
import TaskDetail from './pages/TaskDetail.jsx';
import Users from './pages/Users.jsx';
import Lists from './pages/Lists.jsx';
import Vendors from './pages/Vendors.jsx';
import VendorDetail from './pages/VendorDetail.jsx';
import Account from './pages/Account.jsx';
import Invoices, { InvoiceDetail } from './pages/Invoices.jsx';
import FollowUps, { SearchDialog } from './pages/Activities.jsx';
import Settings from './pages/Settings.jsx';
import Bell from './pages/Notifications.jsx';
import Cases, { CaseDetail } from './pages/Cases.jsx';
import Portal from './pages/Portal.jsx';
import Expenses, { ExpenseDetail } from './pages/Expenses.jsx';
import Reports from './pages/Reports.jsx';
import HR, { EmployeeDetail, PayslipView, hrVisible } from './pages/HR.jsx';

/* Routes live in the URL hash (#/clients/12) so the app works on any host without server rewrites. */
function useRoute() {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'dashboard').split('/');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0); };
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return route;
}

/* Side menu, grouped by department. A heading only shows when someone can open something under it. */
/* Side menu, grouped by department. A heading only shows when someone can open something under it. */
const NAV = [
  { group: '', id: 'dashboard', label: 'Dashboard', icon: 'M3 13h8V3H3zm0 8h8v-6H3zm10 0h8V11h-8zm0-18v6h8V3z' },
  // Sales
  { group: 'Sales', id: 'leads', mod: 'clients', label: 'Leads', icon: 'M3 4h18l-7 8.5V19l-4 2v-8.5z' },
  { group: 'Sales', id: 'clients', mod: 'clients', label: 'Clients', icon: 'M16 11a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.7 0-7 1.3-7 4v3h7v-3c0-1.1.4-2.1 1.2-3A11 11 0 0 0 8 13zm8 0c-2.7 0-8 1.3-8 4v3h16v-3c0-2.7-5.3-4-8-4z' },
  { group: 'Sales', id: 'quotes', mod: 'quotes', label: 'Quotes', icon: 'M3 4h4v16H3zm7 0h4v11h-4zm7 0h4v7h-4z' },
  { group: 'Sales', id: 'follow-ups', mod: 'activities', label: 'Follow-ups', icon: 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 5v5.4l4 2.4-1 1.7-5-3V7z' },
  // Operations
  { group: 'Operations', id: 'projects', mod: 'projects', label: 'Projects', icon: 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z' },
  { group: 'Operations', id: 'tasks', label: 'Tasks', icon: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z' },
  { group: 'Operations', id: 'cases', mod: 'cases', label: 'Cases', icon: 'M12 2 1 21h22zm1 15h-2v-2h2zm0-4h-2V9h2z' },
  // Vendor management
  { group: 'Vendor management', id: 'vendors', mod: 'vendors', label: 'Vendors', icon: 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0 2c-3 0-8 1.5-8 4.5V21h16v-2.5c0-3-5-4.5-8-4.5zm7-6h4v2h-4zm0 4h4v2h-4z' },
  { group: 'Vendor management', id: 'invoices', mod: ['invoices', 'vendor_invoices'], label: 'Invoices', icon: 'M6 2h9l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zm8 1.5V8h4.5zM8 12h8v2H8zm0 4h8v2H8zm0-8h4v2H8z' },
  // People
  { group: 'People', id: 'hr', show: hrVisible, label: 'HR', icon: 'M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm-7 9v-2c0-2.8 4.7-4 7-4s7 1.2 7 4v2zM18 4h4v2h-4zm0 4h4v2h-4z' },
  // Admin
  { group: 'Admin', id: 'reports', mod: 'reports', label: 'Reports', icon: 'M4 20V10h3v10zm6.5 0V4h3v16zM17 20v-7h3v7z' },
  { group: 'Admin', id: 'expenses', mod: 'expenses', label: 'Expenses', icon: 'M21 7H3V5h18zm0 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9zm-5 4a2 2 0 1 0 2 2 2 2 0 0 0-2-2z' },
  { group: 'Admin', id: 'users', label: 'Team', perm: 'team', icon: 'M12 1 3 5v6c0 5.5 3.8 10.7 9 12 5.2-1.3 9-6.5 9-12V5zm0 6a3 3 0 1 1-3 3 3 3 0 0 1 3-3zm0 13.2A9 9 0 0 1 6.3 16c.1-1.9 3.8-3 5.7-3s5.6 1.1 5.7 3a9 9 0 0 1-5.7 4.2z' },
  { group: 'Admin', id: 'lists', label: 'Lists', perm: 'lists', icon: 'M4 6h2v2H4zm4 0h12v2H8zm-4 5h2v2H4zm4 0h12v2H8zm-4 5h2v2H4zm4 0h12v2H8z' },
  { group: 'Admin', id: 'settings', label: 'Settings', show: (u) => flag(u, 'settings') || flag(u, 'company_docs'), icon: 'M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.4-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5A3.5 3.5 0 1 1 16.5 12 3.5 3.5 0 0 1 13 15.5z' },
];

function Login({ company, onSignedIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [sent, setSent] = useState('');
  if (forgot) return (
    <div className="login">
      <form className="login-card" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError('');
        try { const r = await api('password/forgot', { method: 'POST', body: { email } }); setSent(r.message); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="brand big"><span className="mark" />{company}</div>
        <h1>Reset your password</h1>
        {sent ? <p className="form-ok" role="status">{sent}</p> : (<>
          <p className="muted">Enter the email you sign in with. We'll send you a link to choose a new password.</p>
          <label className="field"><span>Email</span>
            <input id="forgot-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn wide" disabled={busy}>{busy ? 'Sending…' : 'Send reset link'}</button>
        </>)}
        <button type="button" className="link" onClick={() => { setForgot(false); setSent(''); setError(''); }}>← Back to sign in</button>
      </form>
    </div>
  );
  return (
    <div className="login">
      <form className="login-card" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true); setError('');
        try { onSignedIn(await api('login', { method: 'POST', body: { email, password } })); }
        catch (err) { setError(err.message); setBusy(false); }
      }}>
        <div className="brand big"><span className="mark" />{company}</div>
        <h1>Sign in</h1>
        <label className="field"><span>Email</span>
          <input id="login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        </label>
        <label className="field"><span>Password</span>
          <input id="login-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn wide" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <button type="button" className="link" onClick={() => { setForgot(true); setError(''); }}>Forgot your password?</button>
        <p className="muted small">Accounts are created by your administrator.</p>
      </form>
    </div>
  );
}

/** Opened from the password reset email (#/reset/<token>): choose a new password, then sign in. */
function ResetPassword({ token, company }) {
  const [state, setState] = useState(null);   // null loading, {name,email} ok, {error}
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    api('me').then((s) => setCsrf(s.csrf)).catch(() => {})
      .then(() => api('password/reset?token=' + encodeURIComponent(token))).then(setState).catch((e) => setState({ error: e.message }));
  }, [token]);
  return (
    <div className="login">
      <form className="login-card" onSubmit={async (e) => {
        e.preventDefault();
        if (p1 !== p2) { setError('The two passwords are different.'); return; }
        setBusy(true); setError('');
        try { await api('password/reset', { method: 'POST', body: { token, password: p1 } }); setDone(true); }
        catch (err) { setError(err.message); }
        setBusy(false);
      }}>
        <div className="brand big"><span className="mark" />{company || 'CRM'}</div>
        <h1>Choose a new password</h1>
        {!state ? <p className="muted">Checking your link…</p>
          : state.error ? <p className="form-error" role="alert">{state.error}</p>
          : done ? <p className="form-ok" role="status">Your password is changed. You can sign in with it now.</p>
          : (<>
            <p className="muted">For {state.name} ({state.email}). Use at least 10 characters.</p>
            <input type="email" autoComplete="username" value={state.email} readOnly hidden />
            <label className="field"><span>New password</span>
              <input id="reset-password" type="password" autoComplete="new-password" minLength={10} value={p1} onChange={(e) => setP1(e.target.value)} required autoFocus />
            </label>
            <label className="field"><span>Type it again</span>
              <input id="reset-password2" type="password" autoComplete="new-password" minLength={10} value={p2} onChange={(e) => setP2(e.target.value)} required />
            </label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn wide" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
          </>)}
        <a className="link" href="#/">{done ? 'Sign in →' : '← Back to sign in'}</a>
      </form>
    </div>
  );
}

/** Vendors open the portal from a private link (#/portal/<token>), without signing in. */
export default function Root() {
  const route = useRoute();
  if (route[0] === 'reset' && route[1]) return <ResetPassword token={route[1]} key={route[1]} />;
  if (route[0] === 'portal' && route[1]) return <ToastProvider><Portal token={route[1]} jobId={route[2] === 'job' ? Number(route[3]) : null} key={route[1]} /></ToastProvider>;
  return <App route={route} />;
}

function App({ route }) {
  const [session, setSession] = useState(null); // null while loading
  const [fatal, setFatal] = useState('');
  const [searching, setSearching] = useState(false);
  const [listsTick, setListsTick] = useState(0);   // re-render once the editable lists arrive
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching(true); }
      else if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) { e.preventDefault(); setSearching(true); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const apply = useCallback((s) => {
    setCsrf(s.csrf);
    setCurrency(s.currency);
    if (s.user) api('lookups').then((l) => { applyLists(l); setListsTick((n) => n + 1); }).catch(() => {});
    document.title = (s.company || 'CRM') + ' CRM';
    setSession(s);
  }, []);

  const refresh = useCallback(() => api('me').then(apply).catch((e) => setFatal(e.message)), [apply]);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const out = () => setSession((s) => (s ? { ...s, user: null } : s));
    addEventListener('crm:signedout', out);
    return () => removeEventListener('crm:signedout', out);
  }, []);

  const signOut = async () => {
    try { const r = await api('logout', { method: 'POST' }); setCsrf(r.csrf); } catch { /* signed out anyway */ }
    setSession((s) => ({ ...s, user: null }));
    location.hash = '';
  };

  if (fatal && !session) return <div className="login"><div className="login-card"><h1>Can't open the CRM</h1><p>{fatal}</p></div></div>;
  if (!session) return <div className="login muted">Loading…</div>;
  if (!session.user) return <Login company={session.company} onSignedIn={apply} />;

  const { user } = session;
  const isAdmin = user.role === 'admin';
  let [page, id] = route;
  const perms = user.perms || [];
  // As in the old system: a module shows in the menu if the role can view or create its records.
  const modOk = (n) => !n.mod || [].concat(n.mod).some((m) => allow(user, m, 'view') || allow(user, m, 'create'));
  const allowed = (n) => (!n.admin || isAdmin) && (!n.perm || isAdmin || perms.includes(n.perm)) && modOk(n) && (!n.show || n.show(user));
  const navItem = NAV.find((n) => n.id === page);
  if (navItem && !allowed(navItem)) page = 'dashboard';

  let body;
  if (page === 'pipeline') page = 'quotes';   // old links
  if (page === 'quotes' && id) body = <QuoteDetail id={Number(id)} key={id} />;
  else if (page === 'quotes') body = <Quotes />;
  else if ((page === 'clients' || page === 'leads') && id) body = <ClientDetail id={Number(id)} key={id} />;
  else if (page === 'leads') body = <Clients kind="leads" key="leads" />;
  else if (page === 'clients') body = <Clients kind="clients" key="clients" />;
  else if (page === 'projects' && id) body = <ProjectDetail id={Number(id)} key={id} />;
  else if (page === 'projects') body = <Projects />;
  else if (page === 'tasks' && id) body = <TaskDetail id={Number(id)} key={id} />;
  else if (page === 'tasks') body = <Tasks />;
  else if (page === 'users') body = <Users />;
  else if (page === 'lists') body = <Lists />;
  else if (page === 'vendors' && id) body = <VendorDetail id={Number(id)} key={id} />;
  else if (page === 'vendors') body = <Vendors />;
  else if (page === 'invoices' && id) body = <InvoiceDetail id={Number(id)} key={id} />;
  else if (page === 'invoices') body = <Invoices />;
  else if (page === 'account') body = <Account />;
  else if (page === 'follow-ups') body = <FollowUps />;
  else if (page === 'cases' && id) body = <CaseDetail id={Number(id)} key={id} />;
  else if (page === 'cases') body = <Cases />;
  else if (page === 'settings') body = <Settings tab={id} key={id} />;
  else if (page === 'expenses' && id) body = <ExpenseDetail id={Number(id)} key={id} />;
  else if (page === 'expenses') body = <Expenses />;
  else if (page === 'reports') body = <Reports />;
  else if (page === 'hr') body = <HR tab={id} key={id} />;
  else if (page === 'employees' && id) body = <EmployeeDetail id={Number(id)} key={id} />;
  else if (page === 'payslips' && id) body = <PayslipView id={Number(id)} key={id} />;
  else if (page === 'documents') { location.replace('#/settings/documents'); body = null; }
  else body = <Dashboard />;

  return (
    <SessionCtx.Provider value={{ ...session, salesSeeAll: session.salesSeeAll || perms.includes('clients.view_all') || perms.includes('clients.edit_all'), signOut, refresh }}>
      <ToastProvider>
        <div className="shell">
          <aside className="side">
            <div className="brand"><span className="mark" />{session.company}<Bell /></div>
            <button className="search-open" onClick={() => setSearching(true)} aria-keyshortcuts="Control+K">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2a8 8 0 0 1 6.3 12.9l5.4 5.4-1.4 1.4-5.4-5.4A8 8 0 1 1 10 2zm0 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12z" /></svg>
              <span>Search</span><kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘K' : 'Ctrl K'}</kbd>
            </button>
            <nav>
              {NAV.filter(allowed).map((n, i, shown) => (<React.Fragment key={n.id}>
                {n.group && n.group !== shown[i - 1]?.group && <div className="nav-group" role="presentation">{n.group}</div>}
                <a href={'#/' + n.id} className={page === n.id ? 'on' : ''} aria-current={page === n.id ? 'page' : undefined}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={n.icon} /></svg>{n.label}
                </a>
              </React.Fragment>))}
            </nav>
            <div className="me">
              <a href="#/account" className={'who' + (page === 'account' ? ' on' : '')}>
                <span className="avatar">{user.name.trim().charAt(0).toUpperCase()}</span>
                <span><b>{user.name}</b><small>{isAdmin ? 'Super admin' : user.role_name || 'Team member'}</small></span>
              </a>
              <button className="link" onClick={signOut}>Sign out</button>
            </div>
          </aside>
          <main className="main" data-lists={listsTick}>{body}</main>
          <datalist id="dl-countries">{COUNTRIES.map((c) => <option key={c} value={c} />)}</datalist>
          <datalist id="dl-currencies">{CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</datalist>
        </div>
        {searching && <SearchDialog onClose={() => setSearching(false)} />}
      </ToastProvider>
    </SessionCtx.Provider>
  );
}
