import React, { useMemo, useState } from 'react';
import { api } from '../api.js';
import { STAGES, money, date, daysFromToday } from '../format.js';
import { Loading, useLoad, useToast } from '../ui.jsx';
import { useSession } from '../session.js';
import { DealForm } from '../forms.jsx';

export default function Pipeline() {
  const { user, salesSeeAll } = useSession();
  const isAdmin = user.role === 'admin';
  const [owner, setOwner] = useState('');
  const { data, error, reload } = useLoad('deals' + (owner ? '?owner=' + owner : ''));
  const { data: users } = useLoad(isAdmin || salesSeeAll ? 'users' : 'me');
  const [deals, setDeals] = useState(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState(null); // deal, or 'new'
  const [dragId, setDragId] = useState(null);
  const [over, setOver] = useState(null);
  const toast = useToast();

  // Keep a local copy so moves show instantly; the server reply confirms them.
  const list = deals && data && deals.src === data ? deals.rows : data;
  const setList = (rows) => setDeals({ src: data, rows });

  const shown = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (list || []).filter((d) => !s || [d.title, d.client_name, d.client_company, d.owner_name].some((x) => x && x.toLowerCase().includes(s)));
  }, [list, search]);

  if (!data) return <Loading error={error} onRetry={reload} />;

  async function move(deal, stage) {
    if (deal.stage === stage || !deal.can_edit) return;
    const before = list;
    setList(list.map((d) => (d.id === deal.id ? { ...d, stage } : d)));
    try {
      const r = await api('deals/' + deal.id, { method: 'PATCH', body: { stage } });
      if (stage === 'won') toast(r.purchase_id ? `Won! Added to ${deal.client_name}'s purchase history.` : 'Marked as won.');
      reload();
    } catch (e) {
      setList(before);
      toast(e.message, 'bad');
    }
  }

  return (
    <>
      <header className="page-head">
        <div>
          <h1>Sales pipeline</h1>
          <p className="muted">Drag a deal to another column, or use its stage menu, to move it. Won and lost show the last 90 days.</p>
        </div>
        <div className="tools">
          <input type="search" placeholder="Search deals" aria-label="Search deals" value={search} onChange={(e) => setSearch(e.target.value)} />
          {(isAdmin || salesSeeAll) && Array.isArray(users) && (
            <select aria-label="Salesperson" value={owner} onChange={(e) => setOwner(e.target.value)}>
              <option value="">Everyone</option>
              {users.filter((u) => u.active === undefined || +u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          )}
          <button className="btn" onClick={() => setEditing('new')}>New deal</button>
        </div>
      </header>

      <div className="board">
        {STAGES.map((s) => {
          const col = shown.filter((d) => d.stage === s.id);
          const total = col.reduce((a, d) => a + Number(d.value), 0);
          return (
            <section
              key={s.id}
              className={'column st-' + s.id + (over === s.id ? ' over' : '')}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setOver(s.id); } }}
              onDragLeave={() => setOver((o) => (o === s.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault(); setOver(null);
                const d = list.find((x) => x.id === dragId);
                setDragId(null);
                if (d) move(d, s.id);
              }}
            >
              <header>
                <h2>{s.label}<span className="count">{col.length}</span></h2>
                <b>{money(total, true)}</b>
              </header>
              <div className="cards">
                {col.length === 0 && <p className="drop-hint">No deals</p>}
                {col.map((d) => {
                  const days = d.expected_close ? daysFromToday(d.expected_close) : null;
                  const late = days !== null && days < 0 && !['won', 'lost'].includes(d.stage);
                  return (
                    <article
                      key={d.id}
                      className={'deal' + (dragId === d.id ? ' dragging' : '')}
                      draggable={d.can_edit}
                      onDragStart={(e) => { setDragId(d.id); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(d.id)); }}
                      onDragEnd={() => { setDragId(null); setOver(null); }}
                    >
                      <button className="deal-open" title={d.can_edit ? 'Edit deal' : 'Open client'} onClick={() => (d.can_edit ? setEditing(d) : (location.hash = '#/clients/' + d.client_id))}>
                        <b>{d.title}</b>
                      </button>
                      <a className="deal-client" href={'#/clients/' + d.client_id}>{d.client_name}{d.client_company ? ' · ' + d.client_company : ''}</a>
                      <div className="deal-meta">
                        <b>{money(d.value)}</b>
                        {d.expected_close && <small className={late ? 'late' : ''}>{late ? 'Overdue · ' : ''}{date(d.expected_close)}</small>}
                      </div>
                      <div className="deal-foot">
                        {(isAdmin || salesSeeAll) && <small className="muted owner">{d.owner_name || 'Unassigned'}</small>}
                        {d.can_edit && (
                          <select aria-label={'Stage of ' + d.title} value={d.stage} onChange={(e) => move(d, e.target.value)}>
                            {STAGES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                          </select>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {editing && (
        <DealForm
          deal={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(v, old, r) => {
            if (v.stage === 'won' && old?.stage !== 'won') toast('Won! Added to the client\'s purchase history.');
            reload();
          }}
        />
      )}
    </>
  );
}
