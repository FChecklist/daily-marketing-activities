import { beforeEach, describe, expect, test } from 'bun:test';
import { handle, guard, ROUTES } from '../functions/_lib/router.js';
import { makeDb, env as mkEnv, login, TOKEN } from './helpers/d1.js';

const NOW = '2026-12-01T10:00:00.000Z';
let db, env, cookie, cookieNow, now;

const call = async (method, path, body, opts = {}) => {
  const at = opts.now || now;
  if (!opts.stale && Date.parse(at) - Date.parse(cookieNow) > 5 * 86400000) { cookie = await login(db, env, at); cookieNow = at; } // long time jumps: fresh session
  const headers = { 'CF-Connecting-IP': '10.0.0.1', ...(opts.nocookie ? {} : { Cookie: cookie }) };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await handle(new Request(`https://x.invalid${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), opts.env || env, { now: opts.now || now });
  return { status: res.status, json: await res.json(), headers: res.headers };
};
const imp = (rows) => call('POST', '/api/contacts/import', { rows, source: 'test' });
const row = (n, extra = {}) => ({ email: `p${n}@example.invalid`, name: `Person ${n}`, segment: 'hoa_us', ...extra });
const send = (email, sender, extra = {}) => call('POST', '/api/sends', {
  email, sender, subject: 'A warm hello', body: 'Dear friend,\nA gentle note.\nhttps://townhall-records.com/', provider_id: 'p1', result: 'ok', ...extra });
const getC = async (email) => (await call('GET', `/api/contacts?q=${encodeURIComponent(email)}`)).json.rows[0];

beforeEach(async () => { db = makeDb(); env = mkEnv(db); now = NOW; cookie = await login(db, env, now); cookieNow = now; });

describe('auth is required on every route', () => {
  test('route table is the whole API and every non-public route answers 401 without a session', async () => {
    expect(ROUTES.filter((r) => r.public).map((r) => r.p)).toEqual(['/api/login']);
    for (const r of ROUTES.filter((x) => !x.public)) {
      const res = await handle(new Request(`https://x.invalid${r.p.replace(':table', 'rules').replace(':id', '1')}`, { method: r.m, headers: { 'Content-Type': 'application/json' }, body: r.m === 'GET' ? undefined : '{}' }), env, { now });
      expect([r.m, r.p, res.status]).toEqual([r.m, r.p, 401]);
      expect(res.status).toBe(401);
    }
  });
  test('a forged, expired or tampered cookie is refused', async () => {
    const good = cookie.split('=')[1];
    const parts = good.split('.');
    for (const bad of ['v1.9999999999.aa.bb', good.slice(0, -2) + 'ab', `v1.1.${parts[2]}.${parts[3]}`, 'garbage'])
      expect((await call('GET', '/api/me', undefined, { nocookie: true, env, now }).then(() => handle(new Request('https://x.invalid/api/me', { headers: { Cookie: `__Host-dma=${bad}` } }), env, { now }))).status).toBe(401);
    // an expired but correctly signed cookie
    const later = '2027-12-31T00:00:00.000Z';
    expect((await call('GET', '/api/me', undefined, { now: later, stale: true })).status).toBe(401);
  });
  test('no token configured (or too short) fails closed with 503, even with a cookie', async () => {
    expect((await call('GET', '/api/me', undefined, { env: { DB: db } })).status).toBe(503);
    expect((await call('GET', '/api/me', undefined, { env: { DB: db, OWNER_TOKEN: 'short' } })).status).toBe(503);
  });
  test('cookie is HttpOnly, Secure, SameSite=Strict and the token is never in the response', async () => {
    const res = await handle(new Request('https://x.invalid/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) }), env, { now });
    const sc = res.headers.get('Set-Cookie');
    expect(sc).toMatch(/HttpOnly/); expect(sc).toMatch(/Secure/); expect(sc).toMatch(/SameSite=Strict/); expect(sc).toMatch(/^__Host-dma=/);
    expect(sc).not.toContain(TOKEN); expect(JSON.stringify(await res.json())).not.toContain(TOKEN);
  });
  test('login rate-limit: 5 wrong tokens then even the right one is refused with 429', async () => {
    const hit = (token) => handle(new Request('https://x.invalid/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '9.9.9.9' }, body: JSON.stringify({ token }) }), env, { now });
    for (let i = 0; i < 5; i++) expect((await hit('wrong')).status).toBe(401);
    expect((await hit('wrong')).status).toBe(429);
    expect((await hit(TOKEN)).status).toBe(429);
    now = '2026-12-01T10:16:00.000Z'; // window passed
    expect((await hit(TOKEN)).status).toBe(200);
  });
  test('M2: 30 bad logins from 30 different IPs do not lock out the right token', async () => {
    const hit = (token, ip) => handle(new Request('https://x.invalid/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ token }) }), env, { now });
    for (let i = 0; i < 30; i++) expect((await hit('wrong', `10.0.0.${i}`)).status).toBe(401);
    expect((await hit('wrong', '10.0.1.1')).status).toBe(429);
    expect((await hit(TOKEN, '10.0.2.2')).status).toBe(200);
  });
  test('M1: secret-looking text is refused on every endpoint, not only the registry', async () => {
    const bad = ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'sk-abcdefghijklmnop', 'password: hunter2'];
    for (const v of bad) {
      const row = { email: 'a@example.invalid', notes: v };
      expect((await call('POST', '/api/contacts/import', { rows: [row] })).status).toBe(422);
      expect((await call('POST', '/api/contacts/import', { rows: [{ email: 'b@example.invalid', source_note: v }] })).status).toBe(422);
      expect((await call('POST', '/api/videos', { day: '2026-12-01', product: 'games', title: v })).status).toBe(422);
      expect((await call('POST', '/api/blogs', { day: '2026-12-01', product: 'games', title: v })).status).toBe(422);
      expect((await call('POST', '/api/posts', { platform: 'x', url: 'https://e.invalid', note: v })).status).toBe(422);
      expect((await call('POST', '/api/activities', { day: '2026-12-01', activity_key: 'k', problem: v })).status).toBe(422);
      expect((await call('POST', '/api/activities', { day: '2026-12-01', activity_key: 'k', evidence_url: v })).status).toBe(422);
    }
    const r = await call('POST', '/api/contacts/import', { rows: [{ email: 'c@example.invalid', notes: 'ghp_abcdefghijklmnopqrstuvwxyz0123456789' }] });
    expect(JSON.stringify(r.json)).not.toContain('ghp_');
    expect((await call('GET', '/api/contacts')).json.rows?.length ?? (await call('GET', '/api/contacts')).json.contacts?.length ?? 0).toBe(0);
    expect((await call('POST', '/api/contacts/import', { rows: [{ email: 'ok@example.invalid', notes: 'plain note' }] })).status).toBe(200);
  });
  test('L1/L2: prototype keys and malformed percent-encoding answer 404, no crash', async () => {
    for (const p of ['/api/reg/constructor', '/api/reg/__proto__', '/api/reg/toString']) expect([p, (await call('GET', p)).status]).toEqual([p, 404]);
    expect((await call('GET', '/api/reg/%')).status).toBe(404);
  });
  test('static pages need a session too (redirect to login); only login assets are public; headers hardened', async () => {
    const next = async () => new Response('page', { status: 200 });
    const r1 = await guard(new Request('https://x.invalid/index.html'), env, next, { now });
    expect(r1.status).toBe(302); expect(r1.headers.get('Location')).toBe('/login.html');
    expect((await guard(new Request('https://x.invalid/changes.html'), env, next, { now })).status).toBe(302);
    expect((await guard(new Request('https://x.invalid/'), env, next, { now })).status).toBe(302);
    const r2 = await guard(new Request('https://x.invalid/login.html'), env, next, { now });
    expect(r2.status).toBe(200); expect(r2.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    const r3 = await guard(new Request('https://x.invalid/index.html', { headers: { Cookie: cookie } }), env, next, { now });
    expect(r3.status).toBe(200);
    expect((await guard(new Request('https://x.invalid/index.html'), { DB: db }, next, { now })).status).toBe(503);
  });
  test('POST without a JSON content type is refused', async () => {
    const res = await handle(new Request('https://x.invalid/api/contacts/import', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'text/plain' }, body: '{"rows":[]}' }), env, { now });
    expect(res.status).toBe(400);
  });
});

describe('import: dedupe and never overwriting reply/stop state', () => {
  test('dedupes by normalised email, inside one file and across imports, keeping the best details', async () => {
    const r1 = (await imp([row(1, { name: 'Al' }), row(1, { email: ' P1@Example.INVALID ', name: 'Alexander Long', org: 'Oak HOA' }), { email: 'bad' }])).json;
    expect(r1).toMatchObject({ inserted: 1, rejected: 1, duplicates_in_input: 1 });
    const r2 = (await imp([row(1, { role: 'Manager', name: 'Al' })])).json;
    expect(r2.merged).toBe(1);
    const c = await getC('p1@example.invalid');
    expect(c).toMatchObject({ name: 'Alexander Long', org: 'Oak HOA', role: 'Manager', product: 'townhall' });
    expect((await call('GET', '/api/contacts')).json.total).toBe(1);
    expect((await imp([row(1, { role: 'Manager', name: 'Al' })])).json.unchanged).toBe(1);
  });
  test('import never overwrites a reply, stop or bounce state', async () => {
    await imp([row(1), row(2), row(3)]);
    await send('p1@example.invalid', 'lisa');
    await call('POST', '/api/replies', { email: 'p1@example.invalid', kind: 'human', snippet: 'Interesting', received_at: '2026-12-02T10:00:00.000Z' });
    await call('POST', '/api/replies', { email: 'p2@example.invalid', kind: 'stop' });
    await call('POST', '/api/replies', { email: 'p3@example.invalid', kind: 'bounce' });
    await imp([row(1, { status: 'new' }), row(2, { status: 'new', last_sent_at: '2020-01-01' }), row(3, { status: 'queued' })]);
    expect((await getC('p1@example.invalid')).status).toBe('replied');
    expect((await getC('p1@example.invalid')).reply_count).toBe(1);
    expect((await getC('p2@example.invalid')).status).toBe('stopped');
    expect((await getC('p3@example.invalid')).status).toBe('bounced');
  });
  test('legacy send history from the old sheet is honoured: lock applies', async () => {
    await imp([row(1, { last_sent_at: '2026-11-20', sender: 'lisa' })]);
    const c = await getC('p1@example.invalid');
    expect(c.status).toBe('sent'); expect(c.lock_until).toBe('2027-05-20T00:00:00.000Z');
    expect((await call('GET', '/api/can-send?email=p1@example.invalid&sender=lisa')).json.ok).toBe(false);
  });
  test('import may escalate to stopped/bounced/invalid but cannot be undone', async () => {
    await imp([row(1)]); await imp([row(1, { status: 'invalid' })]);
    expect((await getC('p1@example.invalid')).status).toBe('invalid');
    await imp([row(1, { status: 'new' })]);
    expect((await getC('p1@example.invalid')).status).toBe('invalid');
  });
  test('over 100 rows refused', async () => expect((await imp(Array.from({ length: 101 }, (_, i) => row(i)))).status).toBe(400));
});

describe('rules through the API', () => {
  beforeEach(async () => { await imp([row(1), row(2), row(3), row(4)]); });
  const A = 'p1@example.invalid';

  test('second mail inside 6 months is refused (any sender); allowed after 6 months', async () => {
    expect((await send(A, 'lisa')).status).toBe(200);
    now = '2026-12-10T10:00:00.000Z';
    const r = await send(A, 'lisa');
    expect(r.status).toBe(409); expect(r.json.reason).toBe('locked');
    expect((await send(A, 'jia')).status).toBe(409);
    expect((await call('GET', `/api/can-send?email=${A}&sender=lisa`)).json).toMatchObject({ ok: false, reason: 'locked' });
    now = '2027-06-01T10:00:00.000Z';
    expect((await send(A, 'lisa')).status).toBe(200);
    expect((await getC(A)).sender).toBe('lisa'); // first sender never changes
  });
  test('human reply unlocks ONE follow-up from the SAME sender only', async () => {
    await send(A, 'lisa');
    now = '2026-12-03T10:00:00.000Z';
    await call('POST', '/api/replies', { email: A, kind: 'human', snippet: 'Tell me more please' });
    expect((await send(A, 'jia', { body: 'Delighted to help.' })).json.reason).toBe('followup_other_sender');
    const f = await send(A, 'lisa', { body: 'Delighted to help further.' });
    expect(f.status).toBe(200); expect(f.json.mode).toBe('followup');
    expect((await send(A, 'lisa', { body: 'Once more.' })).json.reason).toBe('locked');
  });
  test('auto-replies and bounces do not unlock', async () => {
    await send(A, 'lisa'); now = '2026-12-03T10:00:00.000Z';
    await call('POST', '/api/replies', { email: A, kind: 'auto', snippet: 'Out of office' });
    expect((await send(A, 'lisa', { body: 'Again.' })).json.reason).toBe('locked');
  });
  test('a reply asking to stop sets stopped forever (even when posted as kind human)', async () => {
    await send(A, 'lisa'); now = '2026-12-03T10:00:00.000Z';
    const r = await call('POST', '/api/replies', { email: A, kind: 'human', snippet: 'Please stop emailing me' });
    expect(r.json).toMatchObject({ kind: 'stop', status: 'stopped' });
    now = '2031-01-01T00:00:00.000Z';
    expect((await send(A, 'lisa')).json.reason).toBe('stopped');
    await call('POST', '/api/replies', { email: A, kind: 'human', snippet: 'Actually ok, hello' });
    expect((await getC(A)).status).toBe('stopped');
    expect((await call('POST', '/api/contacts/mark', { email: A, status: 'new' })).status).toBe(400);
  });
  test('bounced and invalid contacts are never re-sent', async () => {
    await send(A, 'lisa');
    await call('POST', '/api/replies', { email: A, kind: 'bounce', snippet: 'User unknown' });
    now = '2031-01-01T00:00:00.000Z';
    expect((await send(A, 'lisa')).json.reason).toBe('bounced');
    await call('POST', '/api/contacts/mark', { email: 'p2@example.invalid', status: 'invalid' });
    expect((await send('p2@example.invalid', 'lisa')).json.reason).toBe('invalid');
  });
  test('a failed send does not lock the contact', async () => {
    expect((await send('p3@example.invalid', 'lisa', { result: 'failed' })).status).toBe(200);
    expect((await call('GET', '/api/can-send?email=p3@example.invalid&sender=lisa')).json.ok).toBe(true);
  });
  test('unknown address is not eligible; bad sender refused', async () => {
    expect((await call('GET', '/api/can-send?email=nobody@example.invalid&sender=lisa')).json).toMatchObject({ ok: false, reason: 'not_in_db' });
    expect((await call('GET', `/api/can-send?email=${A}&sender=mallory`)).json.reason).toBe('bad_sender');
  });
  test('tina@lucifertech.com isolation: only the tina sender may carry lucifertech text; nothing is stored of the body', async () => {
    const body = 'Dear friend,\nA note from lucifertech.com\nhttps://lucifertech.com/';
    for (const s of ['lisa', 'jia', 'tia', 'rina']) {
      const r = await send('p4@example.invalid', s, { body });
      expect(r.status).toBe(422); expect(r.json.problems).toContain('lucifertech_only_for_tina');
    }
    expect((await call('GET', '/api/can-send?email=p4@example.invalid&sender=lisa')).json.ok).toBe(true); // refused mail left no lock
    const ok = await send('p4@example.invalid', 'tina', { body });
    expect(ok.status).toBe(200);
    const row = db.raw.query('SELECT * FROM sends').all().pop();
    expect(JSON.stringify(row)).not.toContain('lucifertech');
  });
  test('an unsubscribe line is refused by the API', async () => {
    const r = await send('p4@example.invalid', 'lisa', { body: 'Dear friend,\nhttps://townhall-records.com/\nTo unsubscribe reply STOP' });
    expect(r.status).toBe(422); expect(r.json.problems).toContain('unsubscribe_line_forbidden');
  });
});

describe('registers, counts, summary', () => {
  test('daily register is seeded per day, updatable, and kept per day', async () => {
    const a = (await call('GET', '/api/activities?day=2026-12-01')).json.rows;
    expect(a.length).toBe(17); expect(a[0]).toMatchObject({ activity_key: 'find_hoa_us', target: 50, done: 0, status: 'todo' });
    await call('POST', '/api/activities', { day: '2026-12-01', activity_key: 'find_hoa_us', done: 37, status: 'doing', problem: 'slow site', evidence_url: 'https://e.invalid/x' });
    const b = (await call('GET', '/api/activities?day=2026-12-01')).json.rows[0];
    expect(b).toMatchObject({ done: 37, status: 'doing', problem: 'slow site' });
    expect((await call('GET', '/api/activities?day=2026-12-02')).json.rows[0].done).toBe(0);
    expect((await call('POST', '/api/activities', { day: '2026-12-01', activity_key: 'nope' })).status).toBe(400);
  });
  test('summary and counts reflect sends, replies and bounce share', async () => {
    await imp([row(1), row(2)]);
    await send('p1@example.invalid', 'lisa'); await send('p2@example.invalid', 'lisa');
    await call('POST', '/api/replies', { email: 'p2@example.invalid', kind: 'bounce' });
    await call('POST', '/api/replies', { email: 'p1@example.invalid', kind: 'human', snippet: 'hello' });
    const s = (await call('GET', '/api/summary')).json;
    expect(s).toMatchObject({ contacts_total: 2, sends_total: 2, sends_today: 2, human_replies: 1, bounce_share_all: 0.5, bounce_share_last100: 0.5 });
    const c = (await call('GET', '/api/counts')).json;
    expect(c.sends_by_day[0]).toMatchObject({ day: '2026-12-01', sender: 'lisa', segment: 'hoa_us', n: 2 });
  });
  test('videos, blogs, posts', async () => {
    expect((await call('POST', '/api/videos', { product: 'games', title: 'T', duration_s: 15 })).status).toBe(201);
    expect((await call('POST', '/api/blogs', { product: 'dpdp', title: 'B', word_count: 180 })).status).toBe(201);
    expect((await call('POST', '/api/posts', { platform: 'linkedin', url: 'https://l.invalid/p' })).status).toBe(201);
    expect((await call('POST', '/api/videos', { product: 'nope', title: 'T' })).status).toBe(400);
    expect((await call('GET', '/api/videos')).json.rows.length).toBe(1);
  });
  test('contact search/filter and SQL-wildcard safety', async () => {
    await imp([row(1, { org: 'Oak HOA' }), row(2, { segment: 'ca_india', org: '100% CA' })]);
    expect((await call('GET', '/api/contacts?segment=ca_india')).json.total).toBe(1);
    expect((await call('GET', '/api/contacts?q=oak')).json.total).toBe(1);
    expect((await call('GET', '/api/contacts?q=%25')).json.total).toBe(1); // literal % only
    expect((await call('GET', "/api/contacts?q=' OR 1=1 --")).json.total).toBe(0);
  });
});
