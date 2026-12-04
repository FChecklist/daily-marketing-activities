// Generic registry: one spec table drives list/create/update/soft-delete for every registry table.
// No per-activity hard-coding. Secrets are refused everywhere (we store WHERE a secret lives, never the secret).
import { isoDate } from './rules.js';

const PRODUCT = ['games', 'townhall', 'dpdp', 'rajatsir', 'all', 'housie', 'bingo', 'luckydraw', 'hoa', 'rwa', 'projexa', 'lucifer', 'veda'];
// column: [name, type, opts]  types: s string, i int, b 0/1, d iso date, j json notes, fk (int -> table), e enum
const S = (name, o = {}) => [name, 's', o];
const NOTES = ['notes_json', 'j', {}];

export const TABLES = {
  marketing_activities: { order: 'name', cols: [S('key', { req: 1, max: 60, re: /^[a-z0-9_]+$/ }), S('name', { req: 1 }), ['product', 'e', { list: PRODUCT }], S('channel', { max: 60 }), S('owner_role', { max: 80 }), ['status', 'e', { list: ['active', 'paused', 'planned', 'retired'], def: 'active' }], NOTES] },
  rules: { order: 'id', cols: [S('rule_key', { req: 1, max: 80, re: /^[a-z0-9_]+$/ }), S('text', { req: 1, max: 1000 }), ['scope', 'e', { list: ['global', 'product', 'channel'], def: 'global' }], S('scope_ref', { max: 60 }), S('source', { req: 1, max: 200 }), ['active', 'b', { def: 1 }], NOTES] },
  timetable: { order: 'id', cols: [['activity_id', 'fk', { req: 1, ref: 'marketing_activities' }], ['cadence', 'e', { req: 1, list: ['daily', 'weekly', 'monthly', 'once'] }], S('time_ist', { max: 5, re: /^([01]\d|2[0-3]):[0-5]\d$/ }), S('days', { max: 60 }), ['next_run', 'd', {}], ['last_run', 'd', {}], S('last_result', { max: 300 }), ['active', 'b', { def: 1 }], NOTES] },
  checklists: { order: 'day DESC, id DESC', cols: [['activity_id', 'fk', { req: 1, ref: 'marketing_activities' }], ['day', 'day', { req: 1 }], NOTES] },
  checklist_items: { order: 'id', cols: [['checklist_id', 'fk', { req: 1, ref: 'checklists' }], S('label', { req: 1, max: 300 }), ['done', 'b', { def: 0 }], S('evidence_url', { max: 500 }), S('evidence_path', { max: 500 }), S('done_by', { max: 80 }), ['done_at', 'd', {}], NOTES] },
  playbooks: { order: 'activity_id', cols: [['activity_id', 'fk', { req: 1, ref: 'marketing_activities' }], S('what_to_do', { max: 2000 }), S('how_to_do', { max: 4000 }), S('when_to_do', { max: 1000 }), S('where_to_do', { max: 1000 }), S('why_to_do', { max: 1000 }), NOTES] },
  assets: { order: 'id DESC', cols: [['activity_id', 'fk', { ref: 'marketing_activities' }], S('path_or_url', { req: 1, max: 500 }), S('kind', { max: 60 }), S('repo', { max: 120 }), S('notes', { max: 500 }), NOTES] },
  accounts_access: { order: 'site', cols: [S('site', { req: 1, max: 120 }), S('login_id', { max: 120 }), S('machine_profile', { max: 200 }), S('secret_name', { max: 80, re: /^[A-Z][A-Z0-9_]{2,79}$/ }), ['secret_location', 'e', { list: ['github_secret', 'env_var', 'password_manager', 'cloudflare_secret', 'other'] }], NOTES] },
  channels: { order: 'product, platform', cols: [S('product', { req: 1, max: 60 }), S('platform', { req: 1, max: 60 }), S('url', { max: 500 }), ['status', 'e', { list: ['live', 'planned', 'to_confirm', 'retired'], def: 'to_confirm' }], NOTES] },
  activity_runs: { order: "(status IN ('failed','partial')) DESC, id DESC", cols: [['activity_id', 'fk', { req: 1, ref: 'marketing_activities' }], ['started_at', 'd', { req: 1 }], ['ended_at', 'd', {}], ['count_done', 'n', { def: 0 }], ['count_error', 'n', { def: 0 }], S('errors', { max: 2000 }), ['status', 'e', { list: ['running', 'ok', 'partial', 'failed'], def: 'running' }], NOTES] },
};
export const EXPORT_ORDER = ['marketing_activities', 'rules', 'rule_versions', 'timetable', 'checklists', 'checklist_items', 'playbooks', 'assets', 'accounts_access', 'channels', 'activity_runs', 'audit_log', 'schema_version'];

// ---- secret guard: refuse anything that looks like a credential ----
const SECRET_PATTERNS = [/\b(cfut_|ghp_|gho_|ghs_|github_pat_|xox[bp]-|AKIA[0-9A-Z]{12})/, /\bsk-[A-Za-z0-9_-]{10,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/, /\beyJ[A-Za-z0-9_-]{15,}\./, /\b(password|passwd|pwd|passcode)\s*[:=]\s*\S+/i, /["']?(password|passwd|api_?key|secret_value|access_token|auth_token)["']?\s*:\s*["'][^"']+/i];
export function looksSecret(v) {
  if (typeof v !== 'string') return false;
  return SECRET_PATTERNS.some((r) => r.test(v)) || /^[A-Za-z0-9_+=-]{40,}$/.test(v.trim());
}

/** Walks any JSON value; returns the path (never the value) of the first secret-looking string, else null. */
export function findSecret(v, path = '$', depth = 0) {
  if (depth > 8) return path;
  if (typeof v === 'string') return looksSecret(v) ? path : null;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) { const r = findSecret(v[i], `${path}[${i}]`, depth + 1); if (r) return r; } return null; }
  if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      if (/^["']?(password|passwd|api_?key|secret_value|access_token|auth_token)$/i.test(k) && typeof x === 'string' && x) return `${path}.${k}`;
      const r = findSecret(x, `${path}.${k}`, depth + 1); if (r) return r;
    }
  }
  return null;
}

function clean(spec, input, partial) {
  const out = {}; const errs = [];
  for (const [name, type, o] of spec.cols) {
    const has = Object.prototype.hasOwnProperty.call(input, name);
    if (!has) { if (!partial) { if (o.req) errs.push(`${name}_required`); else if (o.def !== undefined) out[name] = o.def; } continue; }
    let v = input[name];
    if (v === '' || v === undefined) v = null;
    if (v === null) { if (o.req) errs.push(`${name}_required`); out[name] = null; continue; }
    if (type === 'j') { v = typeof v === 'string' ? v : JSON.stringify(v); if (v.length > 4000) errs.push('notes_json_too_long'); else { try { JSON.parse(v); } catch { errs.push('notes_json_invalid'); } } }
    else if (type === 's' || type === 'e') { if (typeof v !== 'string') { errs.push(`${name}_bad`); continue; } v = v.trim(); if (o.max && v.length > o.max) errs.push(`${name}_too_long`); if (o.re && !o.re.test(v)) errs.push(`${name}_bad_format`); if (type === 'e' && !o.list.includes(v)) errs.push(`${name}_bad_value`); }
    else if (type === 'i' || type === 'fk' || type === 'n') { if (!Number.isInteger(v) || v < 0) { errs.push(`${name}_bad`); continue; } }
    else if (type === 'b') { v = v === true || v === 1 || v === '1' ? 1 : v === false || v === 0 || v === '0' ? 0 : (errs.push(`${name}_bad`), null); }
    else if (type === 'd') { v = isoDate(v); if (!v) errs.push(`${name}_bad_date`); }
    else if (type === 'day') { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || !isoDate(v)) errs.push(`${name}_bad_day`); }
    if (typeof v === 'string' && looksSecret(v)) errs.push(`${name}_looks_like_a_secret_store_only_its_name`);
    out[name] = v;
  }
  return { out, errs };
}

const now = () => new Date().toISOString();

async function fkOk(db, spec, vals) {
  for (const [name, type, o] of spec.cols) if (type === 'fk' && vals[name] != null) {
    const r = await db.prepare(`SELECT id FROM ${o.ref} WHERE id=? AND deleted_at IS NULL`).bind(vals[name]).first();
    if (!r) return `${name}_not_found`;
  }
  return null;
}

export async function listRows(db, table, q) {
  if (table === 'rule_versions') {
    const rid = parseInt(q.rule_id, 10);
    return (await db.prepare(`SELECT * FROM rule_versions ${rid ? 'WHERE rule_id=?' : ''} ORDER BY rule_id, version DESC LIMIT 500`).bind(...(rid ? [rid] : [])).all()).results;
  }
  const spec = Object.hasOwn(TABLES, table) ? TABLES[table] : undefined; if (!spec) return null;
  const where = [], args = [];
  if (q.include_deleted !== '1') where.push('deleted_at IS NULL');
  for (const [name, type] of spec.cols) if (q[name] !== undefined && type !== 'j') { where.push(`${name}=?`); args.push(type === 'fk' || type === 'n' || type === 'b' || type === 'i' ? Number(q[name]) : q[name]); }
  const sql = `SELECT * FROM ${table} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY ${spec.order} LIMIT 500`;
  return (await db.prepare(sql).bind(...args).all()).results;
}

async function ruleVersion(db, id, n, r, ts) {
  return db.prepare('INSERT INTO rule_versions (rule_id,version,text,scope,scope_ref,source,active,changed_at) VALUES (?,?,?,?,?,?,?,?)').bind(id, n, r.text, r.scope, r.scope_ref ?? null, r.source, r.active, ts);
}

export async function createRow(db, table, input, ts = now()) {
  const spec = Object.hasOwn(TABLES, table) ? TABLES[table] : undefined; if (!spec) return { error: 'unknown_table', status: 404 };
  const { out, errs } = clean(spec, input || {}, false);
  if (out.scope && out.scope !== 'global' && !out.scope_ref) errs.push('scope_ref_required');
  if (errs.length) return { error: 'invalid', problems: errs, status: 422 };
  const fe = await fkOk(db, spec, out); if (fe) return { error: 'invalid', problems: [fe], status: 422 };
  const names = Object.keys(out);
  try {
    const res = await db.prepare(`INSERT INTO ${table} (${names.join(',')},created_at,updated_at) VALUES (${names.map(() => '?').join(',')},?,?)`).bind(...names.map((n) => out[n]), ts, ts).run();
    const id = res.meta.last_row_id;
    if (table === 'rules') await (await ruleVersion(db, id, 1, out, ts)).run();
    return { ok: true, id, changes: res.meta.changes };
  } catch (e) { return { error: 'conflict_or_duplicate', status: 409 }; }
}

export async function updateRow(db, table, id, input, ts = now()) {
  const spec = Object.hasOwn(TABLES, table) ? TABLES[table] : undefined; if (!spec) return { error: 'unknown_table', status: 404 };
  const old = await db.prepare(`SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL`).bind(id).first();
  if (!old) return { error: 'not_found', status: 404 };
  const { out, errs } = clean(spec, input || {}, true);
  const merged = { ...old, ...out };
  if (merged.scope && merged.scope !== 'global' && !merged.scope_ref) errs.push('scope_ref_required');
  if (errs.length) return { error: 'invalid', problems: errs, status: 422 };
  const fe = await fkOk(db, spec, out); if (fe) return { error: 'invalid', problems: [fe], status: 422 };
  const names = Object.keys(out);
  if (!names.length) return { ok: true, unchanged: true };
  let version = old.version;
  if (table === 'rules' && ['text', 'scope', 'scope_ref', 'source', 'active'].some((k) => k in out && out[k] !== old[k])) version = old.version + 1;
  try {
    await db.prepare(`UPDATE ${table} SET ${names.map((n) => `${n}=?`).join(',')}${table === 'rules' ? ',version=?' : ''},updated_at=? WHERE id=?`).bind(...names.map((n) => out[n]), ...(table === 'rules' ? [version] : []), ts, id).run();
    if (table === 'rules' && version !== old.version) await (await ruleVersion(db, id, version, merged, ts)).run();
  } catch (e) { return { error: 'conflict_or_duplicate', status: 409 }; }
  return { ok: true, version: table === 'rules' ? version : undefined };
}

export async function deleteRow(db, table, id, ts = now()) {
  const spec = Object.hasOwn(TABLES, table) ? TABLES[table] : undefined; if (!spec) return { error: 'unknown_table', status: 404 };
  const old = await db.prepare(`SELECT * FROM ${table} WHERE id=? AND deleted_at IS NULL`).bind(id).first();
  if (!old) return { error: 'not_found', status: 404 };
  await db.prepare(`UPDATE ${table} SET deleted_at=?, updated_at=?${table === 'rules' ? ', active=0, version=version+1' : ''} WHERE id=?`).bind(ts, ts, id).run();
  if (table === 'rules') await (await ruleVersion(db, id, old.version + 1, { ...old, active: 0 }, ts)).run();
  return { ok: true };
}

export async function exportAll(db, includeContacts) {
  const out = { exported_at: now(), schema_version: (await db.prepare('SELECT MAX(version) AS v FROM schema_version').first()).v, tables: {} };
  const names = [...EXPORT_ORDER, ...(includeContacts ? ['contacts', 'sends', 'replies', 'activities', 'videos', 'blogs', 'posts', 'import_log'] : [])];
  for (const n of names) out.tables[n] = (await db.prepare(`SELECT * FROM ${n}`).all()).results;
  return out;
}
