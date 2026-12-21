import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { parseDate } from '../format.js';

/* In-app notifications: a bell in the sidebar with an unread count and a dropdown list. */

function ago(s) {
  const d = parseDate(s);
  if (!d) return '';
  const min = Math.round((Date.now() - d.getTime()) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return min + ' min ago';
  const h = Math.round(min / 60);
  if (h < 24) return h + ' h ago';
  const days = Math.round(h / 24);
  return days === 1 ? 'yesterday' : days + ' days ago';
}

export default function Bell() {
  const [data, setData] = useState({ items: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const load = useCallback(() => api('notifications').then(setData).catch(() => {}), []);

  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 60000);
    addEventListener('focus', load);
    return () => { clearInterval(t); removeEventListener('focus', load); };
  }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const markRead = async (body) => { await api('notifications/read', { method: 'POST', body }).catch(() => {}); load(); };
  const openItem = (n) => {
    if (!n.read_at) markRead({ ids: [n.id] });
    setOpen(false);
    if (n.link) location.hash = n.link.replace(/^#?/, '#');
  };

  return (
    <div className="bell" ref={box}>
      <button className="bell-btn" onClick={() => { setOpen(!open); if (!open) load(); }}
        aria-label={data.unread ? `Notifications, ${data.unread} unread` : 'Notifications'} aria-expanded={open}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22a2.5 2.5 0 0 0 2.4-2h-4.8a2.5 2.5 0 0 0 2.4 2zm7-6V11a7 7 0 0 0-5.5-6.8V3a1.5 1.5 0 0 0-3 0v1.2A7 7 0 0 0 5 11v5l-2 2v1h18v-1z" /></svg>
        {data.unread > 0 && <span className="bell-count">{data.unread > 99 ? '99+' : data.unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notifications">
          <div className="bell-head">
            <b>Notifications</b>
            {data.unread > 0 && <button className="link small" onClick={() => markRead({ all: true })}>Mark all read</button>}
          </div>
          {data.items.length === 0 ? <p className="muted small bell-empty">Nothing yet. You'll be told here when someone assigns you a task, comments, or hands you a client.</p> : (
            <ul>
              {data.items.map((n) => (
                <li key={n.id} className={n.read_at ? '' : 'unread'}>
                  <button onClick={() => openItem(n)}>
                    <b>{n.title}</b>
                    {n.body && <span className="bell-body">{n.body}</span>}
                    <small className="muted">{n.actor_name ? n.actor_name + ' · ' : ''}{ago(n.created_at)}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
