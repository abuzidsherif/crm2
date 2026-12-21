import { allow, useSession } from './session.js';
import React from 'react';

/* CSV export: what you see in a list, as a file Excel and Google Sheets open directly. */

function cell(v) {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? String(v) : String(v);
  // Stop spreadsheet apps from running a cell as a formula.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** columns: [[header, row => value], ...] */
export function downloadCsv(name, columns, rows) {
  const lines = [columns.map(([h]) => cell(h)).join(',')];
  for (const r of rows) lines.push(columns.map(([, f]) => cell(f(r))).join(','));
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  const d = new Date();
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
}

export function ExportButton({ name, columns, rows, label = 'Export', mod }) {
  const { user } = useSession();
  if (mod && !allow(user, mod, 'export')) return null;
  return (
    <button type="button" className="btn ghost small" disabled={!rows || rows.length === 0}
      title={rows?.length ? `Download ${rows.length} row${rows.length === 1 ? '' : 's'} as CSV` : 'Nothing to export'}
      onClick={() => downloadCsv(name, columns, rows)}>
      <svg viewBox="0 0 24 24" aria-hidden="true" className="btn-icon"><path d="M11 3h2v9.2l3.3-3.3 1.4 1.4L12 16 6.3 10.3l1.4-1.4 3.3 3.3zM4 18h16v2H4z" /></svg>
      {label}
    </button>
  );
}
