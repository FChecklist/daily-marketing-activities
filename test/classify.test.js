import { beforeEach, describe, expect, test } from 'bun:test';
import { makeDb, env as mkEnv, login } from './helpers/d1.js';
import { classify, classifyPage } from '../functions/_lib/classify.js';
import { handle } from '../functions/_lib/router.js';

const NOW = '2026-12-01T10:00:00.000Z';
let db, n = 0;
function add(o = {}) {
  n += 1;
  const domain = o.domain || 'example.invalid';
  const c = { email: `p${n}@${domain}`, domain, segment: 'other', status: 'new', reply_count: 0, ...o };
  db.raw.query('INSERT INTO contacts (email,domain,name,org,role,country,segment,status,last_sent_at,lock_until,reply_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(c.email, c.domain, c.name ?? null, c.org ?? null, c.role ?? null, c.country ?? null, c.segment, c.status, c.last_sent_at ?? null, c.lock_until ?? null, c.reply_count, NOW, NOW);
}
beforeEach(() => { db = makeDb(); n = 0; });

describe('classify (pure)', () => {
  test('proposes segments from domain / role / org / history', () => {
    expect(classify({ email: 'a@x.in', domain: 'x.in', role: 'HR Manager' })).toBe('hr_admin_india');
    expect(classify({ email: 'hr@acme.co.in', domain: 'acme.co.in' })).toBe('hr_admin_india');
    expect(classify({ email: 'a@shahca.in', domain: 'shahca.in', org: 'Shah & Co Chartered Accountants' })).toBe('ca_india');
    expect(classify({ email: 'a@x.com', domain: 'x.com', country: 'India', role: 'Chartered Accountant' })).toBe('ca_india');
    expect(classify({ email: 'a@sunrisehoa.org', domain: 'sunrisehoa.org', country: 'USA', org: 'Sunrise HOA' })).toBe('hoa_us');
    expect(classify({ email: 'a@pine.com', domain: 'pine.com', org: 'Pine Homeowners Association' })).toBe('hoa_us');
    expect(classify({ email: 'tnp@college.ac.in', domain: 'college.ac.in', org: 'Training and Placement Cell' })).toBe('placement_india');
  });
  test('no evidence stays other; US-only HR is not India HR; non-India CA words stay other', () => {
    expect(classify({ email: 'info@shop.com', domain: 'shop.com' })).toBe('other');
    expect(classify({ email: 'hr@corp.com', domain: 'corp.com', country: 'USA' })).toBe('other');
    expect(classify({ email: 'a@x.co.uk', domain: 'x.co.uk', org: 'Smith & Co Accountants' })).toBe('other');
  });
});

describe('classifyPage dry-run', () => {
  test('counts only, changes nothing, and excludes blocked / replied / 6-month-locked contacts', async () => {
    add({ domain: 'a.in', role: 'HR Head' });
    add({ domain: 'b.in', role: 'HR Head', status: 'stopped' });
    add({ domain: 'c.in', role: 'HR Head', status: 'bounced' });
    add({ domain: 'd.in', role: 'HR Head', status: 'replied', reply_count: 1 });
    add({ domain: 'e.in', role: 'HR Head', status: 'sent', last_sent_at: '2026-11-01T10:00:00.000Z', lock_until: '2027-05-01T10:00:00.000Z' });
    add({ domain: 'f.in', role: 'HR Head', status: 'sent', last_sent_at: '2026-01-01T10:00:00.000Z', lock_until: '2026-07-01T10:00:00.000Z' });
    add({ domain: 'g.com' });
    const before = db.raw.query('SELECT segment, status, updated_at FROM contacts ORDER BY id').all();
    const r = await classifyPage(db, { afterId: 0, limit: 100, now: NOW });
    expect(r.proposed.hr_admin_india).toBe(2);
    expect(r.proposed.other).toBe(1);
    expect(r.excluded).toEqual({ blocked: 2, replied: 1, locked_6_months: 1 });
    expect(r.changed).toBe(0);
    expect(r.dry_run).toBe(true);
    expect(db.raw.query('SELECT segment, status, updated_at FROM contacts ORDER BY id').all()).toEqual(before);
    expect(JSON.stringify(r)).not.toContain('@');
  });
  test('already-segmented contacts are not scanned; paging works', async () => {
    for (let i = 0; i < 5; i++) add({ domain: `h${i}.in`, role: 'HR' });
    add({ segment: 'hoa_us' });
    const p1 = await classifyPage(db, { afterId: 0, limit: 2, now: NOW });
    expect([p1.scanned, p1.done]).toEqual([2, false]);
    const p3 = await classifyPage(db, { afterId: 4, limit: 2, now: NOW });
    expect([p3.scanned, p3.done]).toEqual([1, true]);
  });
  test('endpoint is GET only, needs login, and returns counts', async () => {
    add({ domain: 'a.in', role: 'HR' });
    const e = mkEnv(db);
    const anon = await handle(new Request('https://x.invalid/api/classify'), e, { now: NOW });
    expect(anon.status).toBe(401);
    const cookie = await login(db, e, NOW);
    const ok = await handle(new Request('https://x.invalid/api/classify', { headers: { Cookie: cookie } }), e, { now: NOW });
    expect((await ok.json()).proposed.hr_admin_india).toBe(1);
    const post = await handle(new Request('https://x.invalid/api/classify', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' }), e, { now: NOW });
    expect(post.status).toBe(405);
  });
});
