export const STAGES = [
  { id: 'lead', label: 'New lead' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'quote_sent', label: 'Quote sent' },
  { id: 'negotiation', label: 'Negotiation' },
  { id: 'won', label: 'Won' },
  { id: 'lost', label: 'Lost' },
];
export const OPEN_STAGES = STAGES.slice(0, 4);
export const stageLabel = (id) => STAGES.find((s) => s.id === id)?.label ?? id;

let currency = 'USD';
export const setCurrency = (c) => { currency = c || 'USD'; };

export function moneyShort(v) {
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(Number(v) || 0); }
  catch { return money(v); }
}

export function money(v, compact = false) {
  const n = Number(v) || 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency', currency,
      maximumFractionDigits: compact || Number.isInteger(n) ? 0 : 2,
      notation: compact && Math.abs(n) >= 100000 ? 'compact' : 'standard',
    }).format(n);
  } catch {
    return currency + ' ' + n.toFixed(2);
  }
}

// Dates from MySQL: "2026-12-18" or "2026-12-18 10:20:00". Parse as local dates, not UTC.
export function parseDate(s) {
  if (!s) return null;
  const [d, t = '00:00:00'] = String(s).split(' ');
  const [y, m, day] = d.split('-').map(Number);
  const [h, mi] = t.split(':').map(Number);
  return new Date(y, m - 1, day, h, mi);
}
export function date(s) {
  const d = parseDate(s);
  return d ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
}
export function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function daysFromToday(s) {
  const d = parseDate(s);
  if (!d) return null;
  const t = parseDate(today());
  return Math.round((d - t) / 86400000);
}
