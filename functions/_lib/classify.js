// Segment classifier, DRY-RUN ONLY. Proposes a segment for contacts currently in segment 'other' and reports COUNTS.
// It never writes to contacts and returns no addresses. A separate, reviewed apply step (not built here) would be needed.
// Contacts that are blocked (stopped/bounced/invalid), replied, or still inside their 6-month lock are EXCLUDED.
import { lockUntil } from './rules.js';

const ROLE_HR = /\b(hr|hrd|human resources?|people (?:and|&) culture|talent|personnel|admin(?:istration|istrator)?|office manager|facility|facilities)\b/i;
const ROLE_CA = /\b(chartered accountants?|c\.?a\.?|auditors?|tax consultants?|company secretar(?:y|ies))\b/i;
const ORG_CA = /(chartered|\bcas\b|\bca\b|& ?co\b|and associates|associates|auditors?|tax ?consult|taxation|accountants?)/i;
const DOM_CA = /(^|[.-])(ca|cas|caa|chartered|auditors?|taxation|accountants?)([.-]|\d|$)|associates|chartered|taxconsult/i;
const HOA_RE = /(\bhoa\b|homeowners?|home ?owners?|condominium|\bcondo\b|property ?management|community ?(?:association|management)|\bpoa\b|neighborhood association)/i;
const PLACEMENT_RE = /(placement|\btnp\b|training (?:and|&) placement|incubat|career (?:cell|services|development)|alumni)/i;
const GENERIC_HR_LOCAL = /^(hr|hrd|hr[._-][a-z]+|admin|careers?|recruit(?:ment|er)?|jobs|people|talent)$/i;

const isIndia = (c) => /^(in|india)$/i.test(c.country || '') || /\.in$/i.test(c.domain || '');
const isUS = (c) => /^(us|usa|united states)$/i.test(c.country || '') || /\.us$/i.test(c.domain || '');

/** Pure: proposed segment for one contact row (evidence from domain, role, org, name, email local part). */
export function classify(c) {
  const dom = (c.domain || '').toLowerCase();
  const local = (c.email || '').split('@')[0] || '';
  const text = `${c.org || ''} ${c.name || ''} ${dom}`;
  if (HOA_RE.test(text) || HOA_RE.test(c.role || '')) { if (isUS(c) || !isIndia(c)) return 'hoa_us'; }
  if (isIndia(c)) {
    if (PLACEMENT_RE.test(text) || PLACEMENT_RE.test(c.role || '')) return 'placement_india';
    if (ROLE_CA.test(c.role || '') || ORG_CA.test(c.org || '') || DOM_CA.test(dom)) return 'ca_india';
    if (ROLE_HR.test(c.role || '') || GENERIC_HR_LOCAL.test(local)) return 'hr_admin_india';
  }
  return 'other';
}

/** Why a contact is excluded from classification/sending (null = included). */
export function exclusion(c, now) {
  if (['stopped', 'bounced', 'invalid'].includes(c.status)) return 'blocked';
  if (c.status === 'replied' || c.reply_count > 0) return 'replied';
  const until = c.lock_until || lockUntil(c.last_sent_at);
  if (c.last_sent_at && until && now < until) return 'locked_6_months';
  return null;
}

/** One page of contacts (by id) currently in 'other'. Returns counts only + next_after_id; caller loops until done:true. */
export async function classifyPage(db, { afterId = 0, limit = 2000, now }) {
  const lim = Math.max(1, Math.min(5000, Math.floor(limit)));
  const { results } = await db.prepare("SELECT id,email,domain,name,org,role,country,status,reply_count,last_sent_at,lock_until FROM contacts WHERE segment='other' AND id > ? ORDER BY id LIMIT ?").bind(afterId, lim).all();
  const proposed = { hr_admin_india: 0, ca_india: 0, hoa_us: 0, placement_india: 0, other: 0 };
  const excluded = { blocked: 0, replied: 0, locked_6_months: 0 };
  for (const c of results) {
    const ex = exclusion(c, now);
    if (ex) { excluded[ex] += 1; continue; }
    proposed[classify(c)] += 1;
  }
  const last = results.length ? results[results.length - 1].id : afterId;
  return { dry_run: true, changed: 0, scanned: results.length, proposed, excluded, next_after_id: last, done: results.length < lim };
}
