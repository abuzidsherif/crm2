import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { money, date, LANGUAGES, SERVICES } from '../format.js';
import { Confirm, Field, FormModal, useToast } from '../ui.jsx';

const n = (v) => Number(String(v ?? '').replace(/[,\s%]/g, '')) || 0;
const fmt = (v, d = 2) => Number(v).toLocaleString(undefined, { maximumFractionDigits: d });

/* ---------- TM analysis tab ---------- */
export function TmTab({ p, reload, endpoint }) {
  const [adding, setAdding] = useState(false);
  const [del, setDel] = useState(null);
  return (
    <>
      <div className="card-head">
        <p className="muted small">Word counts per match band from your CAT tool, weighted by the scheme's percentages.</p>
        {p.can_edit && <button className="btn small" onClick={() => setAdding(true)}>New TM analysis</button>}
      </div>
      {p.tm_analyses.length === 0 ? <p className="muted">No TM analysis yet.</p> : p.tm_analyses.map((t) => (
        <div className="tm-card" key={t.id}>
          <div className="tm-head">
            <div>
              <b>{t.source_lang ? `${t.source_lang} → ${t.target_lang}` : 'All languages'}</b>
              <small className="block muted">{t.scheme_name} scheme · base rate {fmt(t.base_rate, 4)} {p.currency} · {t.created_by_name || 'Former user'}, {date(t.created_at)}</small>
            </div>
            {p.can_edit && <button className="link danger-text" onClick={() => setDel(t)}>Delete</button>}
          </div>
          <div className="scroll">
            <table className="stack">
              <thead><tr><th>Match</th><th className="num">Words</th><th className="num">Pay %</th><th className="num">Weighted words</th><th className="num">Cost</th></tr></thead>
              <tbody>
                {t.bands.map((b) => {
                  const w = b.words * b.percent / 100;
                  return (
                    <tr key={b.label}>
                      <td data-l="Match">{b.label}</td>
                      <td data-l="Words" className="num">{fmt(b.words, 0)}</td>
                      <td data-l="Pay %" className="num">{fmt(b.percent)}%</td>
                      <td data-l="Weighted words" className="num">{fmt(w)}</td>
                      <td data-l="Cost" className="num">{money(w * t.base_rate, false, p.currency)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr><td>Total</td><td className="num"><b>{fmt(t.total_words, 0)}</b></td><td className="num muted">{t.total_words ? fmt(t.weighted_words / t.total_words * 100, 1) + '%' : ''}</td>
                  <td className="num"><b>{fmt(t.weighted_words)}</b></td><td className="num"><b>{money(t.total, false, p.currency)}</b></td></tr>
              </tfoot>
            </table>
          </div>
        </div>
      ))}
      {adding && <TmForm p={p} endpoint={endpoint || 'projects/' + p.id + '/tm'} onClose={() => setAdding(false)} onSaved={reload} />}
      {del && <Confirm title="Delete this TM analysis?" text="The analysis is removed. Service lines already added from it stay on the project."
        onClose={() => setDel(null)} onConfirm={async () => { await api('tm/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </>
  );
}

function TmForm({ p, endpoint, onClose, onSaved }) {
  const [schemes, setSchemes] = useState(null);
  useEffect(() => { api('tm-schemes').then(setSchemes).catch(() => setSchemes([])); }, []);
  const pairs = useMemo(() => {
    const seen = new Map();
    p.services.filter((s) => s.source_lang).forEach((s) => seen.set(s.source_lang + '>' + s.target_lang, s));
    return [...seen.values()];
  }, [p.services]);
  const first = pairs[0];
  if (!schemes) return null;
  const toBands = (sc) => (sc?.bands || []).map((b) => ({ label: b.label, percent: String(b.percent), words: '' }));
  const initial = { scheme: schemes[0]?.name ?? '', bands: toBands(schemes[0]), source_lang: first?.source_lang ?? '', target_lang: first?.target_lang ?? '',
    base_rate: first ? String(Number(first.rate)) : '', add_service: true, service: first?.service || 'Translation' };
  return (
    <FormModal
      wide
      title="New TM analysis"
      initial={initial}
      submitLabel="Save analysis"
      onClose={onClose}
      onSubmit={async (v) => {
        await api(endpoint, { method: 'POST', body: {
          scheme_name: v.scheme, source_lang: v.source_lang, target_lang: v.target_lang, base_rate: v.base_rate,
          bands: v.bands, add_service: v.add_service, service: v.service } });
        onSaved();
      }}
    >
      {(v, set, setV) => {
        const words = v.bands.reduce((a, b) => a + n(b.words), 0);
        const weighted = v.bands.reduce((a, b) => a + n(b.words) * n(b.percent) / 100, 0);
        const setBand = (i, k) => (e) => setV((o) => ({ ...o, bands: o.bands.map((b, j) => (j === i ? { ...b, [k]: e.target.value } : b)) }));
        return (<>
          <datalist id="tm-lang-options">{LANGUAGES.map((l) => <option key={l} value={l} />)}</datalist>
          <datalist id="tm-service-options">{SERVICES.map((l) => <option key={l} value={l} />)}</datalist>
          <Field label="Scheme">
            {schemes.length === 0 ? <p className="muted small">No schemes yet. An admin can add them under Lists.</p> : (
              <select value={v.scheme} onChange={(e) => {
                const sc = schemes.find((x) => x.name === e.target.value);
                setV((o) => ({ ...o, scheme: e.target.value, bands: toBands(sc).map((b) => ({ ...b, words: o.bands.find((x) => x.label === b.label)?.words ?? '' })) }));
              }}>
                {schemes.map((sc) => <option key={sc.id} value={sc.name}>{sc.name}</option>)}
              </select>
            )}
          </Field>
          <Field label={`Base rate per word (${p.currency})`}><input inputMode="decimal" value={v.base_rate} onChange={set('base_rate')} required placeholder="0.08" /></Field>
          {pairs.length > 0 && (
            <Field label="From the project's services" full>
              <select value={v.source_lang + '>' + v.target_lang} onChange={(e) => {
                const s = pairs.find((x) => x.source_lang + '>' + x.target_lang === e.target.value);
                if (s) setV((o) => ({ ...o, source_lang: s.source_lang, target_lang: s.target_lang, base_rate: String(Number(s.rate)), service: s.service }));
              }}>
                {pairs.map((s) => <option key={s.id} value={s.source_lang + '>' + s.target_lang}>{s.source_lang} → {s.target_lang} · {s.service} at {Number(s.rate)}</option>)}
                <option value=">">Other languages</option>
              </select>
            </Field>
          )}
          <Field label="Source language"><input list="tm-lang-options" value={v.source_lang} onChange={set('source_lang')} /></Field>
          <Field label="Target language"><input list="tm-lang-options" value={v.target_lang} onChange={set('target_lang')} /></Field>
          <div className="field full">
            <span>Words per match band</span>
            <div className="scroll">
              <table className="tm-input">
                <thead><tr><th>Match</th><th className="num">Words</th><th className="num">Pay %</th><th className="num">Weighted</th></tr></thead>
                <tbody>
                  {v.bands.map((b, i) => (
                    <tr key={b.label}>
                      <td>{b.label}</td>
                      <td><input aria-label={'Words, ' + b.label} inputMode="numeric" value={b.words} onChange={setBand(i, 'words')} placeholder="0" /></td>
                      <td><input aria-label={'Pay percentage, ' + b.label} inputMode="decimal" value={b.percent} onChange={setBand(i, 'percent')} /></td>
                      <td className="num">{fmt(n(b.words) * n(b.percent) / 100)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td>Total</td><td className="num"><b>{fmt(words, 0)}</b></td><td></td><td className="num"><b>{fmt(weighted)}</b></td></tr></tfoot>
              </table>
            </div>
          </div>
          <p className="total-line full">Cost: <b>{money(weighted * n(v.base_rate), false, p.currency)}</b> <small className="muted">({fmt(weighted)} weighted words × {v.base_rate || 0})</small></p>
          <label className="check full"><input type="checkbox" checked={v.add_service} onChange={set('add_service')} /> Also add it as a {endpoint.startsWith('tasks/') ? "line on this task" : "line in the project's services"} (unit: weighted word)</label>
          {v.add_service && <Field label="Service name"><input list="tm-service-options" value={v.service} onChange={set('service')} maxLength={80} /></Field>}
        </>);
      }}
    </FormModal>
  );
}

/* ---------- Notes tab ---------- */
export function NotesTab({ p, reload }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(null);
  async function add(e) {
    e.preventDefault();
    setBusy(true);
    try { await api('projects/' + p.id + '/notes', { method: 'POST', body: { title, body } }); setTitle(''); setBody(''); reload(); }
    catch (err) { toast(err.message, 'bad'); }
    setBusy(false);
  }
  return (
    <>
      <form className="note-form" onSubmit={add}>
        <input aria-label="Note title" placeholder="Title, e.g. Client approved the glossary" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
        <textarea aria-label="Note" rows={2} placeholder="Details for the team…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={10000} />
        <button className="btn small" disabled={busy}>{busy ? 'Saving…' : 'Add note'}</button>
      </form>
      {p.notes.length === 0 ? <p className="muted">No notes yet.</p> : (
        <ul className="note-list">
          {p.notes.map((note) => (
            <li key={note.id}>
              <div className="note-head">
                <b>{note.title}</b>
                <small className="muted">{note.author_name || 'Former user'} · {date(note.created_at)}</small>
                {note.can_delete && <button className="link danger-text" onClick={() => setDel(note)}>Delete</button>}
              </div>
              {note.body && <p className="pre">{note.body}</p>}
            </li>
          ))}
        </ul>
      )}
      {del && <Confirm title="Delete note?" text={`“${del.title}” will be removed.`} onClose={() => setDel(null)}
        onConfirm={async () => { await api('project-notes/' + del.id, { method: 'DELETE' }); reload(); }} />}
    </>
  );
}
