import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { parseCsv, prepare, chunk } from '../scripts/lib/import-lib.mjs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

describe('versioning', () => {
  test('public copies match the canonical version.json and CHANGELOG.md; version starts at a real semver', () => {
    expect(read('public/version.json')).toBe(read('version.json'));
    expect(read('public/CHANGELOG.txt')).toBe(read('CHANGELOG.md'));
    const v = JSON.parse(read('version.json')).version;
    expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    expect(read('CHANGELOG.md')).toContain(`## ${v}`);
  });
});

describe('dashboard safety', () => {
  const files = readdirSync(new URL('../public', import.meta.url)).filter((f) => /\.(html|js)$/.test(f));
  test('no innerHTML, no inline script, no eval in public files (CSP has no unsafe-inline)', () => {
    for (const f of files) {
      const t = read(`public/${f}`);
      expect([f, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(/.test(t)]).toEqual([f, false]);
      if (f.endsWith('.html')) expect([f, /\sstyle=/i.test(t)]).toEqual([f, false]);
      if (f.endsWith('.html')) expect([f, /<script(?![^>]*\bsrc=)[^>]*>/i.test(t)]).toEqual([f, false]);
    }
  });
});

describe('import tool (offline)', () => {
  const csv = read('scripts/fixtures/fake-contacts.csv');
  test('dry-run on fake rows: invalid, bad domain and duplicates removed, generic mailboxes first', () => {
    const { rows, stats } = prepare(parseCsv(csv));
    expect(stats).toEqual({ read: 7, invalid: 1, bad_domain: 1, duplicates: 1, kept: 4 });
    expect(rows[0].email.startsWith('admin@')).toBe(true);
    expect(rows.at(-1).email).toBe('jane.doe@oak-hoa.example.invalid');
    expect(rows.every((r) => r.email.endsWith('.invalid'))).toBe(true);
  });
  test('csv parser handles quotes; chunking', () => {
    expect(parseCsv('Email,Name\n"a@b.invalid","Smith, Jo ""J"""\n')[0]).toEqual({ email: 'a@b.invalid', name: 'Smith, Jo "J"' });
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
  test('the import script has no live default: --apply is required to send', () => {
    expect(read('scripts/import.mjs')).toContain("args.includes('--apply')");
  });
});

describe('no real secrets or addresses committed', () => {
  test('source files contain no cloudflare token pattern', () => {
    for (const p of ['wrangler.toml', 'KNOWLEDGE.md', 'functions/_lib/auth.js']) expect(read(p)).not.toMatch(/cfut_|Bearer [A-Za-z0-9_-]{30,}/);
  });
});
