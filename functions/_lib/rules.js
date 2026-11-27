// Pure business rules (no I/O). Owner rules of 27 Nov 2026 + email OWNER-RULES. Binding; tests prove each one.
export const SEGMENTS = ['hoa_us', 'ca_india', 'hr_admin_india', 'placement_india', 'other'];
export const STATUSES = ['new', 'queued', 'sent', 'replied', 'stopped', 'bounced', 'invalid'];
export const TERMINAL = ['stopped', 'bounced', 'invalid']; // never mailed again
export const PRODUCTS = ['games', 'townhall', 'dpdp', 'rajatsir'];
export const SENDERS = ['tina', 'tia', 'lisa', 'jia', 'rina'];
export const REPLY_KINDS = ['human', 'bounce', 'auto', 'stop'];
export const SEGMENT_PRODUCT = { hoa_us: 'townhall', ca_india: 'dpdp', hr_admin_india: 'games', placement_india: 'rajatsir' };
export const LOCK_MONTHS = 6;

const EMAIL_RE = /^[a-z0-9._%+'-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const e = raw.trim().replace(/^mailto:/i, '').replace(/^<|>$/g, '').trim().toLowerCase();
  if (e.length > 254 || !EMAIL_RE.test(e)) return null;
  const [local] = e.split('@');
  if (local.startsWith('.') || local.endsWith('.') || e.includes('..')) return null;
  return e;
}

export function addMonths(iso, n) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const day = d.getUTCDate();
  const r = new Date(d.getTime());
  r.setUTCDate(1);
  r.setUTCMonth(r.getUTCMonth() + n);
  const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(day, last));
  return r.toISOString();
}

export function lockUntil(lastSentAt) {
  return lastSentAt ? addMonths(lastSentAt, LOCK_MONTHS) : null;
}

// A human reply that asks to stop must stop that address forever (existing owner rule 1).
export const STOP_RE = /\b(stop|unsubscribe|remove (?:me|us|my)|do not (?:contact|email|mail|write)|don['’]?t (?:contact|email|mail|write)|no more (?:mails?|emails?)|take me off|opt[\s-]?out)\b/i;

const no = (reason) => ({ ok: false, reason });

/**
 * Can `sender` mail this contact now?
 * contact: row from `contacts`. now: ISO string.
 * Returns {ok, mode:'first'|'followup'} or {ok:false, reason}.
 */
export function canSend(contact, sender, now) {
  if (!SENDERS.includes(sender)) return no('bad_sender');
  if (!contact) return no('not_in_db');
  if (TERMINAL.includes(contact.status)) return no(contact.status); // stopped / bounced / invalid: forever
  const last = contact.last_sent_at;
  if (!last) return { ok: true, mode: 'first' };
  const until = lockUntil(last);
  if (until && now >= until) return { ok: true, mode: 'first', lock_until: until }; // new 6-month cycle
  // inside the 6-month lock: only ONE follow-up per human reply, only from the first sender
  const repliedSince = contact.reply_count > 0 && contact.last_reply_at && contact.last_reply_at > last;
  if (repliedSince) {
    if (contact.sender && contact.sender !== sender) return no('followup_other_sender');
    return { ok: true, mode: 'followup', lock_until: until };
  }
  return { ...no('locked'), lock_until: until };
}

const OWNER_NAME_RE = /\b(raajat|agarwal|rajat)\b/i;
const LUCIFER_RE = /lucifer\s*-?\s*tech/i;
const UNSUB_RE = /(unsubscrib|opt[\s-]?out|stop receiving|no longer wish to receive|remove (?:you|me) from|manage (?:your )?(?:preferences|subscription)|reply\s+(?:with\s+)?["']?stop)/i;
const URL_RE = /(?:https?:\/\/|www\.)[^\s<>"')]+/gi;
const CLAIM_RE = /\b(my|we|our|ours)\b/i;

/**
 * Mail text rules. product = contact/segment product; mode = 'first' | 'followup'.
 * Returns {ok, problems[]}. Tone ("flowery, favour-the-user") is a template matter (step 2), not machine-checked.
 */
export function validateMail({ sender, product, subject, body, mode = 'first' }) {
  const p = [];
  if (!SENDERS.includes(sender)) p.push('bad_sender');
  if (typeof subject !== 'string' || !subject.trim()) p.push('empty_subject');
  if (typeof body !== 'string' || !body.trim()) { p.push('empty_body'); return { ok: false, problems: p }; }
  const text = `${subject}\n${body}`;
  if (UNSUB_RE.test(text)) p.push('unsubscribe_line_forbidden');
  if (LUCIFER_RE.test(text) && sender !== 'tina') p.push('lucifertech_only_for_tina');
  if (/\btina@/i.test(text) && sender !== 'tina') p.push('tina_address_only_for_tina');
  const nm = text.match(OWNER_NAME_RE);
  // "Rajat Sir" is the brand of the placement product; the owner's surname and full spelling stay forbidden everywhere.
  if (nm && !(product === 'rajatsir' && /^rajat$/i.test(nm[0]) && !/agarwal|raajat/i.test(text))) p.push('owner_name_forbidden');
  if (/<\/?[a-z!][^>]*>/i.test(body) || /\]\(/.test(body)) p.push('not_plain_text');
  const urls = body.match(URL_RE) || [];
  if (urls.length > 1) p.push('more_than_one_url');
  if (mode === 'first' && urls.length !== 1) p.push('need_exactly_one_url');
  if (urls.some((u) => !/^https?:\/\//i.test(u))) p.push('url_must_be_plain_http');
  if (body.replace(/\r\n/g, '\n').trim().split('\n').length > 10) p.push('over_10_lines');
  if (CLAIM_RE.test(text)) p.push('my_we_claim_forbidden');
  return { ok: p.length === 0, problems: p };
}

export function isoDate(v) {
  if (!v) return null;
  const s = String(v).trim();
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const d = new Date(s.length === 10 ? `${s}T00:00:00.000Z` : s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export const DAILY_TASKS = [
  ['find_hoa_us', 'Find 50 HOA contacts (USA, Townhall)', 50],
  ['find_ca_india', 'Find 50 CA firms (India, DPDP)', 50],
  ['find_hr_admin_india', 'Find 50 HR/Admin contacts (India, games)', 50],
  ['find_placement_india', 'Find 50 placement/incubation cells (Rajat Sir)', 50],
  ['send_hoa_us', 'Send run: HOA (lisa)', 50],
  ['send_ca_india', 'Send run: CA firms (jia)', 50],
  ['send_hr_admin_india', 'Send run: HR/Admin (games)', 50],
  ['send_placement_india', 'Send run: placement cells', 50],
  ['video_games', 'Video 15 s: games', 1],
  ['video_townhall', 'Video 15 s: Townhall', 1],
  ['video_rajatsir', 'Video 15 s: Rajat Sir', 1],
  ['video_dpdp', 'Video 15 s: DPDP', 1],
  ['blog_games', 'Blog (200 words max): games', 1],
  ['blog_townhall', 'Blog (200 words max): Townhall', 1],
  ['blog_rajatsir', 'Blog (200 words max): Rajat Sir', 1],
  ['blog_dpdp', 'Blog (200 words max): DPDP', 1],
  ['social_posts', 'Social posts (LinkedIn, YouTube, Facebook per video)', 12],
].map(([key, label, target]) => ({ key, label, target }));
