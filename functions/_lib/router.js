// One route table = the complete API. Every route needs a valid session unless public:true (only /api/login).
import { verifySession, attemptLogin, clearCookie, authConfigured } from './auth.js';
import * as S from './store.js';
import * as R from './registry.js';
import { runSender } from './sender.js';
import { classifyPage } from './classify.js';

const JSON_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
export const json = (obj, status = 200, extra = {}) => new Response(JSON.stringify(obj), { status, headers: { ...JSON_HEADERS, ...extra } });
const fail = (r) => json({ error: r.error, ...(r.reason ? { reason: r.reason } : {}), ...(r.problems ? { problems: r.problems } : {}), ...(r.lock_until ? { lock_until: r.lock_until } : {}) }, r.status || 400);

async function body(request, { allowSecret = false } = {}) {
  const ct = request.headers.get('Content-Type') || '';
  if (!ct.includes('application/json')) return null; // blocks cross-site form posts (also SameSite=Strict)
  const len = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(len) && len > 400_000) return null; // check declared size before reading (audit L3)
  const text = await request.text();
  if (text.length > 400_000) return null;
  let parsed; try { parsed = JSON.parse(text); } catch { return null; }
  if (!allowSecret) { const at = R.findSecret(parsed); if (at) { const e = new Error('secret'); e.secretPath = at; throw e; } } // no secrets in ANY endpoint (audit M1)
  return parsed;
}

const ctx = (c) => ({ db: c.env.DB, now: c.now });
const q = (c) => Object.fromEntries(new URL(c.request.url).searchParams);

export const ROUTES = [
  { m: 'POST', p: '/api/login', public: true, h: async (c) => {
    const b = await body(c.request, { allowSecret: true });
    const r = await attemptLogin(c.env.DB, c.env, c.request, b && b.token, Date.parse(c.now));
    if (r.status !== 200) return json({ error: r.error }, r.status);
    return json({ ok: true }, 200, { 'Set-Cookie': r.cookie });
  } },
  { m: 'POST', p: '/api/logout', h: async () => json({ ok: true }, 200, { 'Set-Cookie': clearCookie() }) },
  { m: 'GET', p: '/api/me', h: async () => json({ ok: true }) },
  { m: 'GET', p: '/api/summary', h: async (c) => json(await S.summary(c.env.DB, c.now)) },
  { m: 'GET', p: '/api/counts', h: async (c) => json(await S.counts(c.env.DB, q(c).from, q(c).to)) },
  { m: 'GET', p: '/api/contacts', h: async (c) => json(await S.listContacts(c.env.DB, q(c))) },
  { m: 'POST', p: '/api/contacts/import', h: async (c) => {
    const b = await body(c.request);
    if (!b) return json({ error: 'bad_json' }, 400);
    const r = await S.importContacts(c.env.DB, b.rows, { source: b.source, now: c.now });
    if (r.error) return json(r, 400);
    await S.audit(c.env.DB, c.now, 'owner', 'import', `rows=${r.received} inserted=${r.inserted} merged=${r.merged}`);
    return json(r);
  } },
  { m: 'POST', p: '/api/contacts/mark', h: async (c) => {
    const b = await body(c.request);
    if (!b) return json({ error: 'bad_json' }, 400);
    const r = await S.markContact(c.env.DB, b, c.now);
    return r.error ? fail(r) : json(r);
  } },
  { m: 'GET', p: '/api/can-send', h: async (c) => json(await S.checkSend(c.env.DB, q(c).email, q(c).sender, c.now)) },
  { m: 'POST', p: '/api/replies', h: async (c) => {
    const b = await body(c.request);
    if (!b) return json({ error: 'bad_json' }, 400);
    const r = await S.recordReply(c.env.DB, b, c.now);
    if (r.error) return fail(r);
    await S.audit(c.env.DB, c.now, 'owner', `reply_${r.kind}`, null);
    return json(r);
  } },
  { m: 'GET', p: '/api/replies', h: async (c) => json({ rows: await S.listTable(c.env.DB, 'replies') }) },
  { m: 'POST', p: '/api/sends', h: async (c) => {
    const b = await body(c.request);
    if (!b) return json({ error: 'bad_json' }, 400);
    const r = await S.recordSend(c.env.DB, b, c.now);
    if (r.error) return fail(r);
    await S.audit(c.env.DB, c.now, 'owner', `send_${r.mode}_${r.result}`, null);
    return json(r);
  } },
  { m: 'POST', p: '/api/send-run', h: async (c) => { // DRY-RUN unless env.SEND_ENABLED === '1'
    const b = await body(c.request);
    if (!b) return json({ error: 'bad_json' }, 400);
    const r = await runSender(c.env.DB, c.env, { sender: b.sender, now: c.now, limit: b.limit });
    if (r.error) return fail(r);
    await S.audit(c.env.DB, c.now, 'owner', `send_run_${r.mode}_${r.sender}`, String(r.batch.length));
    return json(r);
  } },
  { m: 'GET', p: '/api/classify', h: async (c) => { // DRY-RUN ONLY: counts, never changes a contact, no addresses
    const r = await classifyPage(c.env.DB, { afterId: Number(q(c).after_id) || 0, limit: Number(q(c).limit) || 2000, now: c.now });
    return json(r);
  } },
  { m: 'GET', p: '/api/sends', h: async (c) => json({ rows: await S.listTable(c.env.DB, 'sends') }) },
  { m: 'GET', p: '/api/activities', h: async (c) => {
    const day = (q(c).day || c.now).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return json({ error: 'bad_day' }, 400);
    return json({ day, rows: await S.getActivities(c.env.DB, day, c.now) });
  } },
  { m: 'POST', p: '/api/activities', h: async (c) => {
    const b = await body(c.request);
    if (!b) return json({ error: 'bad_json' }, 400);
    const r = await S.updateActivity(c.env.DB, b, c.now);
    return r.error ? fail(r) : json(r);
  } },
  ...['videos', 'blogs', 'posts'].flatMap((k) => [
    { m: 'GET', p: `/api/${k}`, h: async (c) => json({ rows: await S.listTable(c.env.DB, k) }) },
    { m: 'POST', p: `/api/${k}`, h: async (c) => {
      const b = await body(c.request);
      if (!b) return json({ error: 'bad_json' }, 400);
      const r = await S.addContent(c.env.DB, k, b, c.now);
      return r.error ? fail(r) : json(r, 201);
    } },
  ]),
  ...[
    { m: 'GET', p: '/api/reg/:table', h: async (c) => { const rows = await R.listRows(c.env.DB, c.params.table, q(c)); return rows ? json({ rows }) : json({ error: 'unknown_table' }, 404); } },
    { m: 'POST', p: '/api/reg/:table', h: async (c) => { const b = await body(c.request); if (!b) return json({ error: 'bad_json' }, 400); const r = await R.createRow(c.env.DB, c.params.table, b, c.now); if (r.error) return fail(r); await S.audit(c.env.DB, c.now, 'owner', `create_${c.params.table}`, `id=${r.id}`); return json(r, 201); } },
    { m: 'POST', p: '/api/reg/:table/:id', h: async (c) => { const b = await body(c.request); if (!b) return json({ error: 'bad_json' }, 400); const r = await R.updateRow(c.env.DB, c.params.table, parseInt(c.params.id, 10), b, c.now); if (r.error) return fail(r); await S.audit(c.env.DB, c.now, 'owner', `update_${c.params.table}`, `id=${c.params.id}`); return json(r); } },
    { m: 'POST', p: '/api/reg/:table/:id/delete', h: async (c) => { const r = await R.deleteRow(c.env.DB, c.params.table, parseInt(c.params.id, 10), c.now); if (r.error) return fail(r); await S.audit(c.env.DB, c.now, 'owner', `delete_${c.params.table}`, `id=${c.params.id}`); return json(r); } },
    { m: 'GET', p: '/api/export', h: async (c) => json(await R.exportAll(c.env.DB, q(c).include === 'contacts'), 200, { 'Content-Disposition': 'attachment; filename="dailymarketing-export.json"' }) },
    { m: 'GET', p: '/api/schema', h: async (c) => json({ version: (await c.env.DB.prepare('SELECT MAX(version) AS v FROM schema_version').first()).v, tables: Object.fromEntries(Object.entries(R.TABLES).map(([t, sp]) => [t, sp.cols.map(([n, ty, o]) => ({ name: n, type: ty, required: !!o.req, values: o.list || undefined }))])) }) },
  ],
];

export function match(pattern, path) {
  const a = pattern.split('/'), b = path.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) { if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]); else if (a[i] !== b[i]) return null; }
  return params;
}

export async function handle(request, env, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  let params = {}, route, known;
  try {
    route = ROUTES.find((r) => { const mm = r.m === request.method && match(r.p, path); if (mm) params = mm; return !!mm; });
    known = ROUTES.some((r) => match(r.p, path));
  } catch { return json({ error: 'not_found' }, 404); } // malformed %-encoding (audit L2)
  if (!route) return known ? json({ error: 'method_not_allowed' }, 405) : json({ error: 'not_found' }, 404);
  if (!route.public) {
    if (!authConfigured(env)) return json({ error: 'auth_not_configured' }, 503);
    if (!(await verifySession(request, env, Date.parse(now)))) return json({ error: 'login_required' }, 401);
  }
  try {
    return await route.h({ request, env, now, params });
  } catch (e) {
    if (e && e.secretPath) return json({ error: 'invalid', problems: [`looks_like_a_secret_at_${e.secretPath}_store_only_its_name`] }, 422);
    // never echo internals, rows or tokens
    return json({ error: 'server_error' }, 500);
  }
}

export const PUBLIC_STATIC = new Set(['/login.html', '/login.js', '/style.css']);

export async function guard(request, env, next, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const path = new URL(request.url).pathname;
  const isApi = path === '/api' || path.startsWith('/api/');
  if (isApi) return handle(request, env, opts);
  let res;
  if (PUBLIC_STATIC.has(path)) res = await next();
  else {
    if (!authConfigured(env)) return new Response('Not configured', { status: 503, headers: { 'Cache-Control': 'no-store' } });
    if (!(await verifySession(request, env, Date.parse(now)))) return new Response(null, { status: 302, headers: { Location: '/login.html', 'Cache-Control': 'no-store' } });
    res = await next();
  }
  const h = new Headers(res.headers);
  h.set('Cache-Control', 'no-store');
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'no-referrer');
  h.set('X-Robots-Tag', 'noindex, nofollow');
  h.set('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  return new Response(res.body, { status: res.status, headers: h });
}
