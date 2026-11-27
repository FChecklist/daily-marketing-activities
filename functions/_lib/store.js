// D1 data layer. Rules live in rules.js; this file applies them to rows.
import {
  SEGMENTS, STATUSES, TERMINAL, PRODUCTS, SENDERS, REPLY_KINDS, SEGMENT_PRODUCT, STOP_RE,
  normalizeEmail, lockUntil, canSend, validateMail, isoDate, DAILY_TASKS,
} from './rules.js';

const t = (v, max = 300) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const pick = (v, list) => (list.includes(v) ? v : null);
const longer = (a, b) => (a && b ? (b.length > a.length ? b : a) : a || b);
const minIso = (a, b) => (a && b ? (a < b ? a : b) : a || b);
const maxIso = (a, b) => (a && b ? (a > b ? a : b) : a || b);

export async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function audit(db, now, actor, action, detail) {
  await db.prepare('INSERT INTO audit_log (at, actor, action, detail) VALUES (?,?,?,?)').bind(now, actor, action, detail ?? null).run();
}

export async function getContactByEmail(db, email) {
  const e = normalizeEmail(email);
  return e ? db.prepare('SELECT * FROM contacts WHERE email = ?').bind(e).first() : null;
}

/* ---------- import (dedupe by normalised email; never overwrites reply/stop state) ---------- */
function cleanRow(r, email) {
  const segment = pick(r.segment, SEGMENTS);
  const status = pick(r.status, STATUSES);
  return {
    email, domain: email.split('@')[1],
    name: t(r.name), org: t(r.org), role: t(r.role), country: t(r.country),
    segment, product: pick(r.product, PRODUCTS),
    source_url: t(r.source_url, 500), source_note: t(r.source_note, 500), found_on: isoDate(r.found_on),
    status, first_sent_at: isoDate(r.first_sent_at), last_sent_at: isoDate(r.last_sent_at),
    sender: pick(r.sender, SENDERS), notes: t(r.notes, 500),
  };
}

function mergeRows(old, inc) {
  const out = { ...old };
  out.name = longer(old.name, inc.name);
  out.org = longer(old.org, inc.org);
  out.role = longer(old.role, inc.role);
  out.country = old.country || inc.country;
  out.source_url = old.source_url || inc.source_url;
  out.source_note = old.source_note || inc.source_note;
  out.notes = old.notes || inc.notes;
  out.found_on = minIso(old.found_on, inc.found_on);
  out.segment = !old.segment || old.segment === 'other' ? inc.segment || old.segment || 'other' : old.segment;
  out.product = old.product || inc.product || SEGMENT_PRODUCT[out.segment] || null;
  // legacy send history: earliest first, latest last; sender of the earliest first mail wins
  if (inc.first_sent_at && (!old.first_sent_at || inc.first_sent_at < old.first_sent_at)) out.sender = inc.sender || old.sender;
  else out.sender = old.sender || inc.sender;
  out.first_sent_at = minIso(old.first_sent_at, inc.first_sent_at);
  out.last_sent_at = maxIso(old.last_sent_at, inc.last_sent_at);
  if (!out.first_sent_at && out.last_sent_at) out.first_sent_at = out.last_sent_at;
  // status: import may only ESCALATE to a terminal state; reply/stop/bounce state is never overwritten or cleared
  if (TERMINAL.includes(old.status)) out.status = old.status;
  else if (inc.status && TERMINAL.includes(inc.status)) out.status = inc.status;
  else if (old.status === 'replied') out.status = 'replied';
  else out.status = out.last_sent_at ? 'sent' : (old.status || 'new');
  out.lock_until = lockUntil(out.last_sent_at);
  return out;
}

const FIELDS = ['name', 'org', 'role', 'country', 'segment', 'product', 'source_url', 'source_note', 'found_on', 'status', 'first_sent_at', 'last_sent_at', 'sender', 'notes', 'lock_until'];

export async function importContacts(db, rows, { source, now }) {
  if (!Array.isArray(rows) || rows.length > 100) return { error: 'rows_must_be_array_max_100' };
  const byEmail = new Map();
  let rejected = 0, dupInInput = 0;
  const rejected_index = [];
  rows.forEach((r, i) => {
    const email = r && typeof r === 'object' ? normalizeEmail(r.email) : null;
    if (!email) { rejected++; rejected_index.push(i); return; }
    const c = cleanRow(r, email);
    if (byEmail.has(email)) { dupInInput++; byEmail.set(email, mergeRows({ ...byEmail.get(email), status: byEmail.get(email).status }, c)); } else byEmail.set(email, c);
  });
  const emails = [...byEmail.keys()];
  const existing = new Map();
  if (emails.length) {
    const q = await db.prepare(`SELECT * FROM contacts WHERE email IN (${emails.map(() => '?').join(',')})`).bind(...emails).all();
    for (const row of q.results) existing.set(row.email, row);
  }
  const stmts = [];
  let inserted = 0, merged = 0, unchanged = 0;
  for (const [email, inc] of byEmail) {
    const old = existing.get(email);
    if (!old) {
      const segment = inc.segment || 'other';
      const c = {
        ...inc, segment, product: inc.product || SEGMENT_PRODUCT[segment] || null,
        first_sent_at: inc.first_sent_at || inc.last_sent_at,
      };
      c.status = c.status && TERMINAL.includes(c.status) ? c.status : c.last_sent_at ? 'sent' : (inc.status === 'queued' ? 'queued' : 'new');
      c.lock_until = lockUntil(c.last_sent_at);
      stmts.push(db.prepare(
        `INSERT INTO contacts (email,domain,name,org,role,country,segment,source_url,source_note,found_on,status,first_sent_at,last_sent_at,sender,product,lock_until,notes,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).bind(email, c.domain, c.name, c.org, c.role, c.country, c.segment, c.source_url, c.source_note, c.found_on, c.status, c.first_sent_at, c.last_sent_at, c.sender, c.product, c.lock_until, c.notes, now, now));
      inserted++;
    } else {
      const m = mergeRows(old, inc);
      if (FIELDS.every((f) => (m[f] ?? null) === (old[f] ?? null))) { unchanged++; continue; }
      stmts.push(db.prepare(
        `UPDATE contacts SET name=?,org=?,role=?,country=?,segment=?,product=?,source_url=?,source_note=?,found_on=?,status=?,first_sent_at=?,last_sent_at=?,sender=?,notes=?,lock_until=?,updated_at=? WHERE id=?`,
      ).bind(m.name, m.org, m.role, m.country, m.segment, m.product, m.source_url, m.source_note, m.found_on, m.status, m.first_sent_at, m.last_sent_at, m.sender, m.notes, m.lock_until, now, old.id));
      merged++;
    }
  }
  stmts.push(db.prepare('INSERT INTO import_log (at,source,received,inserted,merged,unchanged,rejected) VALUES (?,?,?,?,?,?,?)').bind(now, t(source, 100), rows.length, inserted, merged, unchanged, rejected));
  await db.batch(stmts);
  return { received: rows.length, inserted, merged, unchanged, rejected, duplicates_in_input: dupInInput, rejected_index };
}

/* ---------- replies / stop / bounce ---------- */
export async function recordReply(db, input, now) {
  const contact = await getContactByEmail(db, input.email);
  if (!contact) return { error: 'not_found', status: 404 };
  if (!REPLY_KINDS.includes(input.kind)) return { error: 'bad_kind', status: 400 };
  const snippet = t(input.snippet, 300);
  const received = isoDate(input.received_at) || now;
  let kind = input.kind;
  if (kind === 'human' && snippet && STOP_RE.test(snippet)) kind = 'stop'; // safety: a human asking to stop is a stop
  let { status, reply_count, last_reply_at } = contact;
  if (kind === 'stop') status = 'stopped';
  else if (kind === 'bounce') { if (status !== 'stopped') status = 'bounced'; }
  else if (kind === 'human') {
    reply_count += 1;
    last_reply_at = maxIso(last_reply_at, received);
    if (!TERMINAL.includes(status)) status = 'replied';
  }
  await db.batch([
    db.prepare('INSERT INTO replies (contact_id,received_at,kind,snippet) VALUES (?,?,?,?)').bind(contact.id, received, kind, snippet),
    db.prepare('UPDATE contacts SET status=?, reply_count=?, last_reply_at=?, updated_at=? WHERE id=?').bind(status, reply_count, last_reply_at, now, contact.id),
  ]);
  return { ok: true, kind, status };
}

/** Manual terminal marks only: invalid / stopped / bounced. Can never clear a state. */
export async function markContact(db, input, now) {
  const contact = await getContactByEmail(db, input.email);
  if (!contact) return { error: 'not_found', status: 404 };
  if (!TERMINAL.includes(input.status)) return { error: 'only_terminal_marks_allowed', status: 400 };
  if (contact.status === 'stopped') return { ok: true, status: 'stopped' };
  await db.prepare('UPDATE contacts SET status=?, updated_at=? WHERE id=?').bind(input.status, now, contact.id).run();
  return { ok: true, status: input.status };
}

/* ---------- eligibility + recording a send (no mail is sent from here) ---------- */
export async function checkSend(db, email, sender, now) {
  const contact = await getContactByEmail(db, email);
  const r = canSend(contact, sender, now);
  return { email_known: !!contact, ...r };
}

export async function recordSend(db, input, now) {
  const contact = await getContactByEmail(db, input.email);
  const verdict = canSend(contact, input.sender, now);
  if (!verdict.ok) return { error: 'refused', reason: verdict.reason, lock_until: verdict.lock_until ?? null, status: 409 };
  const mail = validateMail({ sender: input.sender, product: contact.product, subject: input.subject, body: input.body, mode: verdict.mode });
  if (!mail.ok) return { error: 'mail_rules', problems: mail.problems, status: 422 };
  const result = input.result === 'failed' ? 'failed' : 'ok';
  const hash = await sha256hex(input.body);
  if (result === 'ok') {
    const until = lockUntil(now);
    // optimistic guard: refuses if another run recorded a send for this contact since we read it
    const up = await db.prepare(
      `UPDATE contacts SET status='sent', last_sent_at=?, first_sent_at=COALESCE(first_sent_at, ?), sender=COALESCE(sender, ?), lock_until=?, updated_at=?
       WHERE id=? AND IFNULL(last_sent_at,'')=? AND status NOT IN ('stopped','bounced','invalid')`,
    ).bind(now, now, input.sender, until, now, contact.id, contact.last_sent_at ?? '').run();
    if (!up.meta.changes) return { error: 'refused', reason: 'concurrent_change', status: 409 };
  }
  await db.prepare('INSERT INTO sends (contact_id,sender,kind,subject,body_hash,sent_at,provider_id,result) VALUES (?,?,?,?,?,?,?,?)')
    .bind(contact.id, input.sender, verdict.mode, t(input.subject, 200), hash, now, t(input.provider_id, 100), result).run();
  return { ok: true, mode: verdict.mode, result, lock_until: result === 'ok' ? lockUntil(now) : contact.lock_until };
}

/* ---------- queries ---------- */
const esc = (s) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

export async function listContacts(db, q) {
  const where = [], args = [];
  if (q.segment && SEGMENTS.includes(q.segment)) { where.push('segment = ?'); args.push(q.segment); }
  if (q.status && STATUSES.includes(q.status)) { where.push('status = ?'); args.push(q.status); }
  if (q.sender && SENDERS.includes(q.sender)) { where.push('sender = ?'); args.push(q.sender); }
  if (q.q && q.q.trim()) {
    const like = `%${esc(q.q.trim().toLowerCase().slice(0, 100))}%`;
    where.push("(email LIKE ? ESCAPE '\\' OR lower(IFNULL(name,'')) LIKE ? ESCAPE '\\' OR lower(IFNULL(org,'')) LIKE ? ESCAPE '\\')");
    args.push(like, like, like);
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 50, 1), 200);
  const offset = Math.max(parseInt(q.offset, 10) || 0, 0);
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM contacts ${w}`).bind(...args).first()).n;
  const rows = (await db.prepare(`SELECT * FROM contacts ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all()).results;
  return { total, limit, offset, rows };
}

export async function summary(db, now) {
  const day = now.slice(0, 10);
  const [byStatus, bySegment, sends, todaySends, replies, sentContacts, bouncedSent, last100] = await db.batch([
    db.prepare('SELECT status AS k, COUNT(*) AS n FROM contacts GROUP BY status'),
    db.prepare('SELECT segment AS k, COUNT(*) AS n FROM contacts GROUP BY segment'),
    db.prepare("SELECT COUNT(*) AS n FROM sends WHERE result='ok'"),
    db.prepare("SELECT COUNT(*) AS n FROM sends WHERE result='ok' AND substr(sent_at,1,10)=?").bind(day),
    db.prepare("SELECT COUNT(*) AS n FROM replies WHERE kind='human'"),
    db.prepare('SELECT COUNT(*) AS n FROM contacts WHERE last_sent_at IS NOT NULL'),
    db.prepare("SELECT COUNT(*) AS n FROM contacts WHERE last_sent_at IS NOT NULL AND status='bounced'"),
    db.prepare("SELECT c.status AS s FROM sends s JOIN contacts c ON c.id=s.contact_id WHERE s.result='ok' ORDER BY s.id DESC LIMIT 100"),
  ]);
  const map = (r) => Object.fromEntries(r.results.map((x) => [x.k, x.n]));
  const sc = sentContacts.results[0].n;
  const l100 = last100.results;
  return {
    contacts_total: Object.values(map(byStatus)).reduce((a, b) => a + b, 0),
    by_status: map(byStatus), by_segment: map(bySegment),
    sends_total: sends.results[0].n, sends_today: todaySends.results[0].n, human_replies: replies.results[0].n,
    bounce_share_all: sc ? bouncedSent.results[0].n / sc : 0,
    bounce_share_last100: l100.length ? l100.filter((x) => x.s === 'bounced').length / l100.length : 0,
    last100_count: l100.length,
  };
}

export async function counts(db, from, to) {
  const f = isoDate(from) ? from.slice(0, 10) : '0000-01-01';
  const e = isoDate(to) ? to.slice(0, 10) : '9999-12-31';
  const [s, c, r] = await db.batch([
    db.prepare("SELECT substr(s.sent_at,1,10) AS day, s.sender AS sender, c.segment AS segment, COUNT(*) AS n FROM sends s JOIN contacts c ON c.id=s.contact_id WHERE s.result='ok' AND substr(s.sent_at,1,10) BETWEEN ? AND ? GROUP BY 1,2,3 ORDER BY 1 DESC").bind(f, e),
    db.prepare('SELECT substr(created_at,1,10) AS day, segment, COUNT(*) AS n FROM contacts WHERE substr(created_at,1,10) BETWEEN ? AND ? GROUP BY 1,2 ORDER BY 1 DESC').bind(f, e),
    db.prepare('SELECT substr(received_at,1,10) AS day, kind, COUNT(*) AS n FROM replies WHERE substr(received_at,1,10) BETWEEN ? AND ? GROUP BY 1,2 ORDER BY 1 DESC').bind(f, e),
  ]);
  return { sends_by_day: s.results, contacts_added_by_day: c.results, replies_by_day: r.results };
}

export async function listTable(db, table, limit = 100, orderCol = 'id') {
  const allowed = { replies: 'SELECT r.id, c.email, c.org, r.received_at, r.kind, r.snippet FROM replies r JOIN contacts c ON c.id=r.contact_id ORDER BY r.id DESC LIMIT ?',
    sends: 'SELECT s.id, c.email, s.sender, s.kind, s.subject, s.sent_at, s.result, s.provider_id FROM sends s JOIN contacts c ON c.id=s.contact_id ORDER BY s.id DESC LIMIT ?',
    videos: 'SELECT * FROM videos ORDER BY id DESC LIMIT ?', blogs: 'SELECT * FROM blogs ORDER BY id DESC LIMIT ?', posts: 'SELECT * FROM posts ORDER BY id DESC LIMIT ?' };
  if (!allowed[table]) return [];
  return (await db.prepare(allowed[table]).bind(Math.min(limit, 200)).all()).results;
}

/* ---------- activity register ---------- */
export async function getActivities(db, day, now) {
  await db.batch(DAILY_TASKS.map((k) => db.prepare('INSERT OR IGNORE INTO activities (day,activity_key,target,done,status,updated_at) VALUES (?,?,?,0,\'todo\',?)').bind(day, k.key, k.target, now)));
  const rows = (await db.prepare('SELECT * FROM activities WHERE day = ?').bind(day).all()).results;
  const label = Object.fromEntries(DAILY_TASKS.map((k) => [k.key, k.label]));
  const order = DAILY_TASKS.map((k) => k.key);
  return rows.map((r) => ({ ...r, label: label[r.activity_key] || r.activity_key })).sort((a, b) => order.indexOf(a.activity_key) - order.indexOf(b.activity_key));
}

export async function updateActivity(db, input, now) {
  const day = isoDate(input.day) ? input.day.slice(0, 10) : null;
  if (!day || !DAILY_TASKS.some((k) => k.key === input.activity_key)) return { error: 'bad_activity', status: 400 };
  const status = pick(input.status, ['todo', 'doing', 'done', 'blocked']);
  const done = Number.isInteger(input.done) && input.done >= 0 && input.done <= 100000 ? input.done : null;
  await getActivities(db, day, now);
  await db.prepare('UPDATE activities SET done=COALESCE(?,done), status=COALESCE(?,status), evidence_url=COALESCE(?,evidence_url), problem=?, updated_at=? WHERE day=? AND activity_key=?')
    .bind(done, status, t(input.evidence_url, 500), t(input.problem, 500), now, day, input.activity_key).run();
  return { ok: true };
}

/* ---------- videos / blogs / posts ---------- */
export async function addContent(db, kind, i, now) {
  const day = isoDate(i.day) ? i.day.slice(0, 10) : now.slice(0, 10);
  if (kind === 'videos') {
    if (!PRODUCTS.includes(i.product) || !t(i.title)) return { error: 'bad_input', status: 400 };
    await db.prepare('INSERT INTO videos (day,product,title,duration_s,linkedin_url,youtube_url,facebook_url,site_url,tags,seo_note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(day, i.product, t(i.title), Number.isInteger(i.duration_s) ? i.duration_s : null, t(i.linkedin_url, 500), t(i.youtube_url, 500), t(i.facebook_url, 500), t(i.site_url, 500), t(i.tags, 300), t(i.seo_note, 300), now).run();
  } else if (kind === 'blogs') {
    if (!PRODUCTS.includes(i.product) || !t(i.title)) return { error: 'bad_input', status: 400 };
    await db.prepare('INSERT INTO blogs (day,product,title,word_count,url,tags,created_at) VALUES (?,?,?,?,?,?,?)')
      .bind(day, i.product, t(i.title), Number.isInteger(i.word_count) ? i.word_count : null, t(i.url, 500), t(i.tags, 300), now).run();
  } else {
    if (!t(i.platform, 40)) return { error: 'bad_input', status: 400 };
    await db.prepare('INSERT INTO posts (platform,url,posted_at,ref_type,ref_id,note) VALUES (?,?,?,?,?,?)')
      .bind(t(i.platform, 40), t(i.url, 500), isoDate(i.posted_at) || now, pick(i.ref_type, ['video', 'blog']), Number.isInteger(i.ref_id) ? i.ref_id : null, t(i.note, 300)).run();
  }
  return { ok: true };
}
