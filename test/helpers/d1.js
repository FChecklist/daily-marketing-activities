// Minimal D1-compatible adapter over bun:sqlite so tests run with no wrangler/miniflare (RAM is tight).
import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function makeDb() {
  const sql = new Database(':memory:');
  sql.exec('PRAGMA foreign_keys=ON');
  const dir = join(import.meta.dir, '..', '..', 'migrations');
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) sql.exec(readFileSync(join(dir, f), 'utf8'));
  const norm = (a) => a.map((x) => (x === undefined ? null : x));
  const isSelect = (q) => /^\s*select/i.test(q);
  const stmt = (query, args = []) => ({
    query, args,
    bind: (...a) => stmt(query, norm(a)),
    first: async () => sql.query(query).get(...args) ?? null,
    all: async () => ({ results: sql.query(query).all(...args), success: true }),
    run: async () => { const r = sql.query(query).run(...args); return { success: true, meta: { changes: r.changes, last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return {
    raw: sql,
    prepare: (q) => stmt(q),
    batch: async (stmts) => {
      sql.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(isSelect(s.query) ? await s.all() : await s.run());
        sql.exec('COMMIT');
        return out;
      } catch (e) { sql.exec('ROLLBACK'); throw e; }
    },
  };
}

export const TOKEN = 'test-token-0123456789-abcdefghijklmnopqrstuvwxyz'; // fake, tests only
export const env = (db) => ({ DB: db, OWNER_TOKEN: TOKEN });

export async function login(db, e, now) {
  const { handle } = await import('../../functions/_lib/router.js');
  const res = await handle(new Request('https://x.invalid/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' }, body: JSON.stringify({ token: TOKEN }) }), e, { now });
  return res.headers.get('Set-Cookie').split(';')[0];
}
