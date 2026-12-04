import { beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { handle, ROUTES, match } from '../functions/_lib/router.js';
import { makeDb, env as mkEnv, login } from './helpers/d1.js';
import { looksSecret, TABLES } from '../functions/_lib/registry.js';

const NOW = '2026-12-01T10:00:00.000Z';
let db, env, cookie;
const call = async (method, path, body) => {
  const res = await handle(new Request(`https://x.invalid${path}`, { method, headers: { Cookie: cookie, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, { now: NOW });
  return { status: res.status, json: await res.json() };
};
const seed = () => db.raw.exec(readFileSync(new URL('../seed/0001_registry_seed.sql', import.meta.url), 'utf8'));
const act = async (key = 'a_one') => (await call('POST', '/api/reg/marketing_activities', { key, name: 'A', product: 'games', channel: 'email' })).json.id;

beforeEach(async () => { db = makeDb(); env = mkEnv(db); cookie = await login(db, env, NOW); });

describe('schema', () => {
  test('schema_version has v1 and v2; every registry table is soft-deletable and timestamped', () => {
    expect(db.raw.query('SELECT version FROM schema_version ORDER BY 1').all().map((r) => r.version)).toEqual([1, 2]);
    for (const t of Object.keys(TABLES)) {
      const cols = db.raw.query(`PRAGMA table_info(${t})`).all().map((c) => c.name);
      expect([t, ['deleted_at', 'created_at', 'updated_at', 'notes_json'].every((c) => cols.includes(c))]).toEqual([t, true]);
    }
  });
  test('foreign keys exist on child tables', () => {
    for (const [t, ref] of [['timetable', 'marketing_activities'], ['checklists', 'marketing_activities'], ['checklist_items', 'checklists'], ['playbooks', 'marketing_activities'], ['activity_runs', 'marketing_activities'], ['rule_versions', 'rules']])
      expect([t, db.raw.query(`PRAGMA foreign_key_list(${t})`).all().some((f) => f.table === ref)]).toEqual([t, true]);
  });
  test('email 6-month lock tables are untouched (contacts still has lock_until)', () => {
    expect(db.raw.query('PRAGMA table_info(contacts)').all().some((c) => c.name === 'lock_until')).toBe(true);
  });
});

describe('seed', () => {
  test('seed is idempotent and fills activities, 8 rules, timetable, playbooks, channels', () => {
    seed(); seed();
    const n = (t) => db.raw.query(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    expect([n('marketing_activities'), n('rules'), n('rule_versions'), n('timetable'), n('playbooks'), n('channels')]).toEqual([20, 8, 8, 20, 15, 16]);
    const keys = db.raw.query('SELECT rule_key FROM rules').all().map((r) => r.rule_key);
    for (const k of ['no_unsubscribe_line', 'one_mail_per_6_months', 'second_mail_only_on_reply', 'stop_reply_never_again', 'plain_mail_one_url', 'flowery_favour_user_tone', 'payments_only_itservices_razorpay', 'no_checkbox_agree_buttons']) expect(keys).toContain(k);
    expect(db.raw.query("SELECT COUNT(*) AS n FROM rules WHERE source IS NULL OR source=''").get().n).toBe(0);
  });
  test('seed holds no secret-looking text and no email addresses', () => {
    const t = readFileSync(new URL('../seed/0001_registry_seed.sql', import.meta.url), 'utf8');
    expect(t).not.toMatch(/[A-Za-z0-9._-]+@[A-Za-z0-9.-]+\.[a-z]{2,}/);
    expect(t).not.toMatch(/cfut_|ghp_|password\s*[:=]/i);
  });
});

describe('generic CRUD', () => {
  test('create, list, update, soft delete; deleted hidden unless asked; export keeps them', async () => {
    const id = await act();
    expect((await call('GET', '/api/reg/marketing_activities')).json.rows.length).toBe(1);
    expect((await call('POST', `/api/reg/marketing_activities/${id}`, { status: 'paused' })).status).toBe(200);
    expect((await call('GET', '/api/reg/marketing_activities?status=paused')).json.rows.length).toBe(1);
    expect((await call('POST', `/api/reg/marketing_activities/${id}/delete`)).status).toBe(200);
    expect((await call('GET', '/api/reg/marketing_activities')).json.rows.length).toBe(0);
    expect((await call('GET', '/api/reg/marketing_activities?include_deleted=1')).json.rows.length).toBe(1);
    expect((await call('POST', `/api/reg/marketing_activities/${id}`, { status: 'active' })).status).toBe(404);
  });
  test('validation: enums, formats, required, unknown table, foreign keys, duplicates', async () => {
    expect((await call('POST', '/api/reg/marketing_activities', { key: 'Bad Key', name: 'x' })).json.problems).toContain('key_bad_format');
    expect((await call('POST', '/api/reg/marketing_activities', { key: 'k', name: 'x', status: 'nope' })).status).toBe(422);
    expect((await call('POST', '/api/reg/timetable', { activity_id: 999, cadence: 'daily' })).json.problems).toContain('activity_id_not_found');
    expect((await call('POST', '/api/reg/nope', {})).status).toBe(404);
    await act('dup'); expect((await call('POST', '/api/reg/marketing_activities', { key: 'dup', name: 'y' })).status).toBe(409);
    const id = await act('k2');
    expect((await call('POST', '/api/reg/timetable', { activity_id: id, cadence: 'daily', time_ist: '25:99' })).status).toBe(422);
    expect((await call('POST', '/api/reg/timetable', { activity_id: id, cadence: 'daily', time_ist: '09:30', days: 'daily' })).status).toBe(201);
  });
  test('v0.4.1 brand products: bingo (and every new brand) accepted on create and edit; unknown product still refused', async () => {
    const r = await call('POST', '/api/reg/marketing_activities', { key: 'bingo_daily', name: 'Bingo daily', product: 'bingo', channel: 'email' });
    expect(r.status).toBe(201);
    expect((await call('GET', '/api/reg/marketing_activities?product=bingo')).json.rows.map((x) => x.key)).toEqual(['bingo_daily']);
    for (const p of ['housie', 'luckydraw', 'hoa', 'rwa', 'projexa', 'lucifer', 'veda', 'games', 'all'])
      expect([p, (await call('POST', `/api/reg/marketing_activities/${r.json.id}`, { product: p })).status]).toEqual([p, 200]);
    const bad = await call('POST', '/api/reg/marketing_activities', { key: 'xyz_one', name: 'X', product: 'xyz' });
    expect(bad.status).toBe(422);
    expect(bad.json.problems).toContain('product_bad_value');
    expect((await call('POST', `/api/reg/marketing_activities/${r.json.id}`, { product: 'xyz' })).json.problems).toContain('product_bad_value');
    expect((await call('GET', '/api/reg/marketing_activities?key=xyz_one')).json.rows.length).toBe(0);
  });
  test('checklist per activity per day, items with evidence and done flag; one checklist per day', async () => {
    const id = await act();
    const cl = (await call('POST', '/api/reg/checklists', { activity_id: id, day: '2026-12-01' })).json.id;
    expect((await call('POST', '/api/reg/checklists', { activity_id: id, day: '2026-12-01' })).status).toBe(409);
    expect((await call('POST', '/api/reg/checklists', { activity_id: id, day: '2026-13-45' })).status).toBe(422);
    const it = (await call('POST', '/api/reg/checklist_items', { checklist_id: cl, label: 'Post video' })).json.id;
    await call('POST', `/api/reg/checklist_items/${it}`, { done: true, evidence_url: 'https://e.invalid/p', done_by: 'BOSS', done_at: NOW });
    expect((await call('GET', `/api/reg/checklist_items?checklist_id=${cl}`)).json.rows[0]).toMatchObject({ done: 1, done_by: 'BOSS', evidence_url: 'https://e.invalid/p' });
  });
  test('runs: failed runs are listed first so faults show first', async () => {
    const id = await act();
    for (const s of ['ok', 'failed', 'ok']) await call('POST', '/api/reg/activity_runs', { activity_id: id, started_at: NOW, status: s, count_done: 5, count_error: s === 'failed' ? 2 : 0 });
    expect((await call('GET', '/api/reg/activity_runs')).json.rows[0].status).toBe('failed');
  });
});

describe('rules keep version history', () => {
  test('text change bumps version and keeps old text; no-op edit does not; delete deactivates', async () => {
    const id = (await call('POST', '/api/reg/rules', { rule_key: 'r1', text: 'Original', source: 'owner 2026-11-27' })).json.id;
    await call('POST', `/api/reg/rules/${id}`, { text: 'Changed', source: 'owner 2026-12-01' });
    await call('POST', `/api/reg/rules/${id}`, { text: 'Changed' });
    const rule = (await call('GET', '/api/reg/rules')).json.rows[0];
    expect(rule).toMatchObject({ version: 2, text: 'Changed' });
    const h = (await call('GET', `/api/reg/rule_versions?rule_id=${id}`)).json.rows;
    expect(h.map((x) => [x.version, x.text])).toEqual([[2, 'Changed'], [1, 'Original']]);
    await call('POST', `/api/reg/rules/${id}/delete`);
    expect((await call('GET', `/api/reg/rule_versions?rule_id=${id}`)).json.rows[0]).toMatchObject({ version: 3, active: 0 });
  });
  test('scope product/channel needs a scope_ref', async () => {
    expect((await call('POST', '/api/reg/rules', { rule_key: 'r2', text: 't', source: 's', scope: 'product' })).json.problems).toContain('scope_ref_required');
  });
});

describe('credentials are never stored, only where they live', () => {
  test('accounts_access takes secret NAME and location only', async () => {
    const ok = await call('POST', '/api/reg/accounts_access', { site: 'LinkedIn page', login_id: 'someone@example.invalid', machine_profile: 'Chrome profile 4', secret_name: 'LINKEDIN_DPDP_PASSWORD', secret_location: 'password_manager' });
    expect(ok.status).toBe(201);
    const bad = await call('POST', '/api/reg/accounts_access', { site: 'x', secret_name: 'hunter2-real-password' });
    expect(bad.status).toBe(422);
  });
  test('secret-looking values are refused in every field of every table', async () => {
    for (const v of ['ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'cfut_abc123', 'password: hunter2', 'sk-abcdefghijklmnop', 'A'.repeat(48), '-----BEGIN PRIVATE KEY-----']) {
      expect([v.slice(0, 8), looksSecret(v)]).toEqual([v.slice(0, 8), true]);
      const r = await call('POST', '/api/reg/assets', { path_or_url: 'C:/x', notes: v });
      expect([v.slice(0, 8), r.status]).toEqual([v.slice(0, 8), 422]);
    }
    expect((await call('POST', '/api/reg/assets', { path_or_url: 'C:/x', notes_json: { password: 'abc' } })).status).toBe(422);
    expect(looksSecret('C:\\ct\\marketing-ledger\\email\\OPERATIONS.md')).toBe(false);
    expect((await call('POST', '/api/reg/assets', { path_or_url: 'https://github.com/FChecklist/daily-marketing-activities/blob/main/KNOWLEDGE.md', kind: 'doc', repo: 'FChecklist/daily-marketing-activities' })).status).toBe(201);
  });
});

describe('export and auth', () => {
  test('export includes registry + schema version, contacts only on request', async () => {
    seed();
    const e = (await call('GET', '/api/export')).json;
    expect(e.schema_version).toBe(2); expect(e.tables.rules.length).toBe(8); expect(e.tables.contacts).toBeUndefined();
    expect((await call('GET', '/api/export?include=contacts')).json.tables.contacts).toEqual([]);
    expect(JSON.stringify(e)).not.toMatch(/OWNER_TOKEN/);
  });
  test('every registry route needs a login', async () => {
    for (const r of ROUTES.filter((x) => x.p.includes(':') || x.p === '/api/export' || x.p === '/api/schema')) {
      const url = r.p.replace(':table', 'rules').replace(':id', '1');
      const res = await handle(new Request(`https://x.invalid${url}`, { method: r.m, headers: { 'Content-Type': 'application/json' }, body: r.m === 'POST' ? '{}' : undefined }), env, { now: NOW });
      expect([r.p, res.status]).toEqual([r.p, 401]);
    }
  });
  test('route matcher', () => { expect(match('/api/reg/:table/:id', '/api/reg/rules/5')).toEqual({ table: 'rules', id: '5' }); expect(match('/api/reg/:table', '/api/reg/a/b')).toBeNull(); });
});
