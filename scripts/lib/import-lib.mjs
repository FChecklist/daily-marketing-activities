// Import helpers: parse CSV/JSON, local dedupe, domain filter (placeholder), batching. No network here.
import { normalizeEmail } from '../../functions/_lib/rules.js';

export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); if (row.some((x) => x !== '')) rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

// Column names seen in the old Sheet / Drive exports map onto the contact fields.
const ALIASES = { email_address: 'email', e_mail: 'email', mail: 'email', company: 'org', organisation: 'org', organization: 'org', title: 'role', url: 'source_url', link: 'source_url', date_sent: 'last_sent_at' };
export function mapRow(r) {
  const o = {};
  for (const [k, v] of Object.entries(r)) o[ALIASES[k] || k] = v;
  return o;
}

// PLACEHOLDER domain filter (step 1): real lists come from the bounce analysis in a later step.
export const KNOWN_BAD_DOMAINS = new Set(['example.com', 'test.com', 'mailinator.com', 'localhost']);
const GENERIC_ORDER = ['admin', 'hr', 'office', 'info', 'contact', 'hello', 'manager', 'secretary', 'support'];

export function genericRank(email) {
  const local = email.split('@')[0].split(/[+.]/)[0];
  const i = GENERIC_ORDER.indexOf(local);
  return i === -1 ? 99 : i; // role mailboxes first (admin@ before hr@ per bounce analysis), person-style last
}

export function prepare(rawRows, { badDomains = KNOWN_BAD_DOMAINS } = {}) {
  const seen = new Map(); const stats = { read: rawRows.length, invalid: 0, bad_domain: 0, duplicates: 0, kept: 0 };
  for (const raw of rawRows) {
    const r = mapRow(raw);
    const email = normalizeEmail(r.email);
    if (!email) { stats.invalid++; continue; }
    if (badDomains.has(email.split('@')[1])) { stats.bad_domain++; continue; }
    if (seen.has(email)) { stats.duplicates++; continue; } // server merges richer rows; locally keep the first
    seen.set(email, { ...r, email });
  }
  const rows = [...seen.values()].sort((a, b) => genericRank(a.email) - genericRank(b.email));
  stats.kept = rows.length;
  return { rows, stats };
}

export const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
