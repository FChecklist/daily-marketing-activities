import { beforeEach, describe, expect, test } from 'bun:test';
import { makeDb, env as mkEnv, login } from './helpers/d1.js';
import { runSender } from '../functions/_lib/sender.js';
import { senderConfig } from '../functions/_lib/config.js';
import { makeCloudflareMailer } from '../functions/_lib/cf-email.js';
import { ALL_TEMPLATES, renderMail } from '../functions/_lib/templates.js';
import { validateMail, SENDERS } from '../functions/_lib/rules.js';
import { handle } from '../functions/_lib/router.js';

const NOW = '2026-12-01T10:00:00.000Z';
const URLS = { URL_GAMES: 'https://g.example.invalid/', URL_TOWNHALL: 'https://t.example.invalid/', URL_DPDP: 'https://d.example.invalid/', URL_RAJATSIR: 'https://r.example.invalid/' };
let db;
const CFG = JSON.stringify(Object.fromEntries(['tina', 'tia', 'lisa', 'jia'].map((s) => [s, { from: `${s}@mail.example.invalid`, provider: 'cloudflare', enabled: true }])));
const base = () => ({ ...mkEnv(db), ...URLS, URL_LUCIFERTECH: 'https://l.example.invalid/', CF_ACCOUNT_ID: 'acc', CF_EMAIL_TOKEN: 'tok', SENDER_CONFIG: CFG });
const live = (extra = {}) => ({ ...base(), SEND_ENABLED: '1', ...extra });
const dry = (extra = {}) => ({ ...base(), ...extra });

let n = 0;
async function add(o = {}) {
  n += 1;
  const c = { email: `p${n}@example.invalid`, segment: 'hoa_us', product: 'townhall', status: 'new', name: `Person ${n}`, ...o };
  db.raw.query('INSERT INTO contacts (email,domain,name,segment,product,status,sender,first_sent_at,last_sent_at,lock_until,reply_count,last_reply_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(c.email, 'example.invalid', c.name, c.segment, c.product, c.status, c.sender ?? null, c.last_sent_at ?? null, c.last_sent_at ?? null,
      c.last_sent_at ? new Date(Date.parse(c.last_sent_at) + 183 * 86400000).toISOString() : null, c.reply_count ?? 0, c.last_reply_at ?? null, NOW, NOW);
  return c.email;
}
const sendsCount = () => db.raw.query('SELECT COUNT(*) n FROM sends').get().n;
const spy = () => { const calls = []; const f = async (m) => { calls.push(m); return { provider_id: 'x1' }; }; f.calls = calls; return f; };

beforeEach(() => { db = makeDb(); n = 0; });

describe('selection rules', () => {
  test('no second mail inside 6 months (sent 1 month ago is never selected)', async () => {
    await add({ status: 'sent', sender: 'lisa', last_sent_at: '2026-11-01T10:00:00.000Z' });
    const m = spy();
    const r = await runSender(db, live(), { sender: 'lisa', now: NOW, mailer: m });
    expect(r.batch.length).toBe(0); expect(m.calls.length).toBe(0); expect(sendsCount()).toBe(0);
  });
  test('after 6 months the address becomes eligible again', async () => {
    await add({ status: 'sent', sender: 'lisa', last_sent_at: '2026-05-01T10:00:00.000Z' });
    const r = await runSender(db, dry(), { sender: 'lisa', now: NOW });
    expect(r.batch.length).toBe(1);
  });
  test('a human reply allows ONE follow-up from the same (first) sender only', async () => {
    await add({ status: 'replied', sender: 'lisa', last_sent_at: '2026-11-01T10:00:00.000Z', reply_count: 1, last_reply_at: '2026-11-05T10:00:00.000Z' });
    const other = await runSender(db, dry(), { sender: 'jia', now: NOW });
    expect(other.batch.length).toBe(0);
    const m = spy();
    const same = await runSender(db, live(), { sender: 'lisa', now: NOW, mailer: m });
    expect(same.batch.map((b) => [b.mode, b.action])).toEqual([['followup', 'sent']]);
    expect(m.calls.length).toBe(1);
    const again = await runSender(db, live(), { sender: 'lisa', now: '2026-12-01T11:00:00.000Z', mailer: m });
    expect(again.batch.length).toBe(0); // reply consumed
  });
  test('stopped, bounced, invalid are never selected; segment and sender mapping holds', async () => {
    for (const status of ['stopped', 'bounced', 'invalid']) await add({ status });
    await add({ segment: 'ca_india', product: 'dpdp' });
    const r = await runSender(db, dry(), { sender: 'lisa', now: NOW });
    expect(r.batch.length).toBe(0);
    const j = await runSender(db, dry(), { sender: 'jia', now: NOW });
    expect(j.batch.length).toBe(1);
  });
  test('daily cap defaults to 10 and is configurable; counts what was already used today', async () => {
    for (let i = 0; i < 15; i++) await add();
    const r = await runSender(db, dry(), { sender: 'lisa', now: NOW });
    expect(r.cap).toBe(10); expect(r.batch.length).toBe(10);
    const m = spy();
    const a = await runSender(db, live({ DAILY_CAP: '3' }), { sender: 'lisa', now: NOW, mailer: m });
    expect(a.batch.length).toBe(3);
    const b = await runSender(db, live({ DAILY_CAP: '3' }), { sender: 'lisa', now: NOW, mailer: m });
    expect(b.batch.length).toBe(0); expect(b.note).toBe('cap_reached'); expect(m.calls.length).toBe(3);
  });
  test('tina and tia never pick the same fresh contact', async () => {
    for (let i = 0; i < 6; i++) await add({ segment: 'hr_admin_india', product: null });
    const a = await runSender(db, dry(), { sender: 'tina', now: NOW });
    const b = await runSender(db, dry(), { sender: 'tia', now: NOW });
    const ids = new Set([...a.batch, ...b.batch].map((x) => x.contact_id));
    expect(ids.size).toBe(a.batch.length + b.batch.length); expect(ids.size).toBe(6);
  });
});

describe('reservation and concurrency', () => {
  test('reserve BEFORE send: the lock is already set when the mailer is called', async () => {
    const email = await add();
    let seen;
    const mailer = async () => { seen = db.raw.query('SELECT last_sent_at, lock_until FROM contacts WHERE email=?').get(email); return { provider_id: 'p' }; };
    await runSender(db, live(), { sender: 'lisa', now: NOW, mailer });
    expect(seen.last_sent_at).toBe(NOW); expect(seen.lock_until).toBeTruthy();
  });
  test('two concurrent runs never double-reserve or double-send', async () => {
    for (let i = 0; i < 8; i++) await add();
    const m = spy();
    await Promise.all([runSender(db, live(), { sender: 'lisa', now: NOW, mailer: m }), runSender(db, live(), { sender: 'lisa', now: NOW, mailer: m }), runSender(db, live(), { sender: 'lisa', now: NOW, mailer: m })]);
    const dup = db.raw.query('SELECT contact_id, COUNT(*) c FROM sends GROUP BY contact_id HAVING c > 1').all();
    expect(dup).toEqual([]);
    expect(m.calls.length).toBe(sendsCount());
    expect(new Set(m.calls.map((c) => c.to)).size).toBe(m.calls.length);
  });
  test('a failed mailer leaves the reservation (never silently retried) and records failed', async () => {
    await add();
    const r = await runSender(db, live(), { sender: 'lisa', now: NOW, mailer: async () => { throw new Error('boom'); } });
    expect(r.batch[0].action).toBe('failed_reserved');
    expect(db.raw.query('SELECT result FROM sends').get().result).toBe('failed');
    const m = spy();
    const again = await runSender(db, live(), { sender: 'lisa', now: '2026-12-01T12:00:00.000Z', mailer: m });
    expect(m.calls.length).toBe(0); expect(again.batch.length).toBe(0);
  });
});

describe('dry-run and the send flag', () => {
  test('dry-run (flag unset, 0, true, yes) reserves nothing and calls no mailer', async () => {
    await add();
    for (const flag of [undefined, '0', 'true', 'yes', ' 1']) {
      const m = spy();
      const r = await runSender(db, dry(flag === undefined ? {} : { SEND_ENABLED: flag }), { sender: 'lisa', now: NOW, mailer: m });
      expect(r.mode).toBe('dry_run'); expect(r.batch[0].action).toBe('would_send'); expect(m.calls.length).toBe(0);
    }
    expect(sendsCount()).toBe(0);
    expect(db.raw.query('SELECT last_sent_at FROM contacts').get().last_sent_at).toBeNull();
  });
  test('the endpoint is dry-run by default and returns no addresses', async () => {
    await add();
    const e = dry(); const cookie = await login(db, e, NOW);
    const res = await handle(new Request('https://x.invalid/api/send-run', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'CF-Connecting-IP': '10.0.0.1' }, body: JSON.stringify({ sender: 'lisa' }) }), e, { now: NOW });
    const j = await res.json();
    expect(res.status).toBe(200); expect(j.mode).toBe('dry_run'); expect(JSON.stringify(j)).not.toContain('@');
    expect(sendsCount()).toBe(0);
  });
  test('the Cloudflare adapter refuses unless SEND_ENABLED is exactly "1", and never touches the network then', async () => {
    let called = 0; const f = async () => { called++; return new Response('{}'); };
    for (const flag of [undefined, '0', 'true']) await expect(makeCloudflareMailer({ SEND_ENABLED: flag, CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, f)({ from: 'a@b.c', to: 'd@e.f', subject: 's', text: 't' })).rejects.toThrow('sending_disabled');
    expect(called).toBe(0);
    const ok = await makeCloudflareMailer({ SEND_ENABLED: '1', CF_ACCOUNT_ID: 'a', CF_EMAIL_TOKEN: 't' }, async () => new Response(JSON.stringify({ success: true, result: { id: 'm1' } }), { status: 200 }))({ from: 'a@b.c', to: 'd@e.f', subject: 's', text: 't' });
    expect(ok.provider_id).toBe('m1');
  });
});

describe('templates (one per sender)', () => {
  const UNSUB = /(unsubscrib|opt[\s-]?out|stop receiving|remove (you|me) from|manage (your )?(preferences|subscription)|reply\s+(with\s+)?["']?stop)/i;
  const AGREE = /\b(i agree|agree|accept|consent)\b/i;
  test('every sender has its own template: no unsubscribe, no agree wording, one url, <=200 words, <=10 lines, validator passes', () => {
    expect(Object.keys(ALL_TEMPLATES.FIRST).sort()).toEqual(['jia', 'lisa', 'tia', 'tina']);
    const subjects = new Set();
    for (const sender of ['tina', 'tia', 'lisa', 'jia']) {
      const m = renderMail({ sender, mode: 'first', name: 'Asha K', url: 'https://x.example.invalid/' });
      subjects.add(m.subject);
      const text = `${m.subject}\n${m.body}`;
      expect(UNSUB.test(text)).toBe(false); expect(AGREE.test(text)).toBe(false);
      expect((m.body.match(/https?:\/\//g) || []).length).toBe(1);
      expect(m.body.split(/\s+/).length).toBeLessThanOrEqual(200);
      expect(validateMail({ sender, product: null, ...m, mode: 'first' })).toEqual({ ok: true, problems: [] });
      const f = renderMail({ sender, mode: 'followup', name: 'Asha' });
      expect(UNSUB.test(f.body) || AGREE.test(f.body)).toBe(false);
      expect(validateMail({ sender, product: null, ...f, mode: 'followup' }).ok).toBe(true);
    }
    expect(subjects.size).toBe(4);
  });
  test('pitches match the owner brief', () => {
    const t = (s) => renderMail({ sender: s, mode: 'first', name: 'A', url: 'https://x.example.invalid/' }).body;
    expect(t('tina')).toMatch(/Lucifertech/); expect(t('tina')).toMatch(/HR and Admin/);
    expect(t('tia')).toMatch(/Corporate Tambola/); expect(t('lisa')).toMatch(/Townhall/); expect(t('jia')).toMatch(/Digital Personal Data Protection/);
  });
  test('raw template source contains no unsubscribe wording', async () => {
    const src = await Bun.file(new URL('../functions/_lib/templates.js', import.meta.url)).text();
    expect(UNSUB.test(src.replace(/\/\/.*$/gm, ''))).toBe(false);
  });
});

describe('per-sender config (fails closed)', () => {
  test('defaults: documented from addresses and providers; lisa/jia from is unknown; nobody enabled', () => {
    const t = senderConfig({}, 'tina'), a = senderConfig({}, 'tia'), l = senderConfig({}, 'lisa');
    expect([t.from, t.provider, a.from, a.provider, l.from, l.provider]).toEqual(['tina@lucifertech.com', 'google', 'tia@corporatetambola.com', 'cloudflare', null, 'cloudflare']);
    for (const s of ['tina', 'tia', 'lisa', 'jia']) { expect(senderConfig({}, s).enabled).toBe(false); expect(senderConfig({}, s).cap).toBe(10); }
  });
  test('global flag on but sender not enabled => dry-run, nothing reserved or sent', async () => {
    await add();
    const m = spy();
    const r = await runSender(db, live({ SENDER_CONFIG: JSON.stringify({ lisa: { from: 'lisa@mail.example.invalid', enabled: false } }) }), { sender: 'lisa', now: NOW, mailer: m });
    expect(r.mode).toBe('dry_run'); expect(r.note).toBe('sender_disabled'); expect(m.calls.length).toBe(0); expect(sendsCount()).toBe(0);
  });
  test('sender enabled but flag not "1" => dry-run', async () => {
    await add(); const m = spy();
    const r = await runSender(db, dry({ SEND_ENABLED: 'true' }), { sender: 'lisa', now: NOW, mailer: m });
    expect(r.mode).toBe('dry_run'); expect(sendsCount()).toBe(0); expect(m.calls.length).toBe(0);
  });
  test('misconfiguration fails closed BEFORE any reservation, with a clear reason', async () => {
    await add(); const m = spy();
    const cases = [
      [{ SENDER_CONFIG: JSON.stringify({ lisa: { enabled: true } }) }, 'from_address_not_configured'], // lisa has no from by default
      [{ CF_EMAIL_TOKEN: undefined }, 'cloudflare_credentials_missing'],
      [{ CF_ACCOUNT_ID: undefined }, 'cloudflare_credentials_missing'],
      [{ URL_TOWNHALL: undefined }, 'product_url_missing_URL_TOWNHALL'],
      [{ SENDER_CONFIG: '{not json' }, 'sender_config_json_invalid'],
      [{ SENDER_CONFIG: JSON.stringify({ lisa: { from: 'lisa@a.example.invalid', domain: 'b.example.invalid', enabled: true } }) }, 'domain_does_not_match_from'],
      [{ SENDER_CONFIG: JSON.stringify({ lisa: { from: 'lisa@a.example.invalid', provider: 'smtp', enabled: true } }) }, 'provider_unknown'],
    ];
    for (const [extra, reason] of cases) {
      const r = await runSender(db, live(extra), { sender: 'lisa', now: NOW, mailer: m });
      expect([r.error, r.problems]).toEqual(['sender_config_invalid', expect.arrayContaining([reason])]);
    }
    expect(sendsCount()).toBe(0); expect(m.calls.length).toBe(0);
  });
  test('tina (Google) is refused live: no Google adapter exists, nothing is invented', async () => {
    await add({ segment: 'hr_admin_india', product: null });
    const r = await runSender(db, live({ SENDER_CONFIG: JSON.stringify({ tina: { enabled: true } }) }), { sender: 'tina', now: NOW, mailer: spy() });
    expect(r.problems).toContain('provider_google_not_implemented'); expect(sendsCount()).toBe(0);
  });
  test('each sender mails only from its own address and only its own segment; unclassified (other) is never mailed', async () => {
    await add({ segment: 'other', product: null }); await add({ segment: 'hr_admin_india', product: null }); await add({ segment: 'hoa_us' }); await add({ segment: 'ca_india', product: 'dpdp' });
    const m = spy();
    for (const s of ['tina', 'tia', 'lisa', 'jia']) await runSender(db, live(), { sender: s, now: NOW, mailer: m });
    expect(m.calls.length).toBe(3);
    expect(m.calls.every((c) => c.from.endsWith('@mail.example.invalid'))).toBe(true);
    expect(m.calls.map((c) => c.from.split('@')[0]).sort()).toEqual(['jia', 'lisa', expect.stringMatching(/^(tina|tia)$/)]);
  });
  test('per-sender cap override', async () => {
    for (let i = 0; i < 6; i++) await add();
    const r = await runSender(db, dry({ SENDER_CONFIG: JSON.stringify({ lisa: { cap: 2 } }) }), { sender: 'lisa', now: NOW });
    expect([r.cap, r.batch.length]).toEqual([2, 2]);
  });
});
