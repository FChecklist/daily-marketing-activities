// Daily sender. DRY-RUN unless env.SEND_ENABLED === '1'. In real mode every mail is RESERVED (recordSend, which sets the
// 6-month lock) BEFORE the mailer is called; the mailer is never called for a contact whose reservation was refused.
import { canSend, validateMail, SEGMENT_PRODUCT } from './rules.js';
import { recordSend } from './store.js';
import { renderMail, PRODUCT_URL_ENV } from './templates.js';

export const DEFAULT_CAP = 10;
export const SEND_SENDERS = ['tina', 'tia', 'lisa', 'jia'];
const SEGMENTS_OF = { lisa: ['hoa_us'], jia: ['ca_india'], tina: ['hr_admin_india', 'placement_india', 'other'], tia: ['hr_admin_india', 'placement_india', 'other'] };

export const capFor = (env) => { const n = Number(env.DAILY_CAP); return Number.isInteger(n) && n > 0 && n <= 50 ? n : DEFAULT_CAP; };
const dayStart = (now) => `${now.slice(0, 10)}T00:00:00.000Z`;

async function usedToday(db, sender, now) {
  const r = await db.prepare('SELECT COUNT(*) AS n FROM sends WHERE sender=? AND sent_at>=?').bind(sender, dayStart(now)).first();
  return r.n;
}

async function candidates(db, sender, now, scan) {
  const segs = SEGMENTS_OF[sender];
  const ph = segs.map(() => '?').join(',');
  const { results } = await db.prepare(
    `SELECT * FROM contacts WHERE segment IN (${ph}) AND status NOT IN ('stopped','bounced','invalid')
     AND (last_sent_at IS NULL OR lock_until <= ? OR reply_count > 0) ORDER BY id LIMIT ?`,
  ).bind(...segs, now, scan).all();
  return results;
}

// tina and tia share the general pool: first mails split by id parity; follow-ups go only to the FIRST sender.
const mine = (c, sender, verdict) => {
  if (verdict.mode === 'followup') return c.sender === sender;
  if (sender === 'tina' || sender === 'tia') return (c.id % 2 === 0) === (sender === 'tina');
  return true;
};

/** Plan (and, only when SEND_ENABLED=1, reserve + send) today's batch for one sender. `batch` never contains addresses. */
export async function runSender(db, env, { sender, now, limit, mailer } = {}) {
  if (!SEND_SENDERS.includes(sender)) return { error: 'bad_sender', status: 400 };
  const live = env.SEND_ENABLED === '1';
  const cap = capFor(env);
  const used = await usedToday(db, sender, now);
  const room = Math.max(0, Math.min(cap - used, Number.isInteger(limit) && limit > 0 ? limit : cap));
  const out = { sender, mode: live ? 'live' : 'dry_run', cap, used_today: used, batch: [], skipped: {} };
  const skip = (r) => { out.skipped[r] = (out.skipped[r] || 0) + 1; };
  if (live && !mailer) return { error: 'no_mailer', status: 500 };
  if (live && !env.SEND_DOMAIN) return { error: 'send_domain_missing', status: 500 };
  if (room === 0) return { ...out, note: 'cap_reached' };
  for (const c of await candidates(db, sender, now, room * 20 + 50)) {
    if (out.batch.length >= room) break;
    const v = canSend(c, sender, now);
    if (!v.ok || !mine(c, sender, v)) { skip(v.ok ? 'other_sender' : v.reason); continue; }
    const product = c.product || SEGMENT_PRODUCT[c.segment];
    const url = env[PRODUCT_URL_ENV[product]];
    const mail = renderMail({ sender, product, mode: v.mode, name: c.name, url });
    if (!mail) { skip('no_template_or_url'); continue; }
    if (!validateMail({ sender, product, ...mail, mode: v.mode }).ok) { skip('template_invalid'); continue; }
    const item = { contact_id: c.id, mode: v.mode, product, subject: mail.subject };
    if (!live) { out.batch.push({ ...item, action: 'would_send' }); continue; }
    if (await usedToday(db, sender, now) >= cap) { out.note = 'cap_reached'; break; } // a parallel run may have used the room
    // 1) RESERVE first. Refused (409/422) => no mail.
    const r = await recordSend(db, { email: c.email, sender, ...mail, result: 'ok' }, now);
    if (r.error) { skip(r.reason || r.error); continue; }
    const row = await db.prepare('SELECT id FROM sends WHERE contact_id=? ORDER BY id DESC LIMIT 1').bind(c.id).first();
    // 2) only now send; 3) mark the outcome. The lock stays either way: a failed attempt is never silently retried.
    try {
      const m = await mailer({ from: `${sender}@${env.SEND_DOMAIN}`, to: c.email, subject: mail.subject, text: mail.body });
      await db.prepare('UPDATE sends SET provider_id=? WHERE id=?').bind(m?.provider_id ?? null, row.id).run();
      out.batch.push({ ...item, action: 'sent' });
    } catch {
      await db.prepare("UPDATE sends SET result='failed' WHERE id=?").bind(row.id).run();
      out.batch.push({ ...item, action: 'failed_reserved' });
    }
  }
  return out;
}
