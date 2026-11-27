#!/usr/bin/env node
// Usage: node scripts/import.mjs <file.csv|file.json> [--dry-run] [--source name]
// Real run needs env DMA_URL (https://dailymarketingactivities.pages.dev) and DMA_TOKEN (the owner token). Never printed.
// Default is DRY-RUN unless --apply is given. Do NOT run on real data until the deploy checklist says so.
import { readFileSync } from 'node:fs';
import { parseCsv, prepare, chunk } from './lib/import-lib.mjs';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const apply = args.includes('--apply') && !args.includes('--dry-run');
const source = args.includes('--source') ? args[args.indexOf('--source') + 1] : file;
if (!file) { console.error('give a .csv or .json file'); process.exit(2); }

const text = readFileSync(file, 'utf8');
const raw = file.toLowerCase().endsWith('.json') ? JSON.parse(text) : parseCsv(text);
const { rows, stats } = prepare(Array.isArray(raw) ? raw : raw.rows || []);
console.log(`read ${stats.read}, invalid ${stats.invalid}, bad domain ${stats.bad_domain}, duplicates ${stats.duplicates}, to import ${stats.kept}`);

if (!apply) { console.log('DRY RUN: nothing sent. Add --apply to send to the live database.'); process.exit(0); }

const base = process.env.DMA_URL, token = process.env.DMA_TOKEN;
if (!base || !token) { console.error('DMA_URL and DMA_TOKEN are required for --apply'); process.exit(2); }
const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
if (!login.ok) { console.error(`login failed (${login.status})`); process.exit(1); }
const cookie = login.headers.get('set-cookie').split(';')[0];
const tot = { inserted: 0, merged: 0, unchanged: 0, rejected: 0 };
for (const part of chunk(rows, 100)) {
  const r = await fetch(`${base}/api/contacts/import`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ rows: part, source }) });
  if (!r.ok) { console.error(`import failed (${r.status})`); process.exit(1); }
  const j = await r.json();
  for (const k of Object.keys(tot)) tot[k] += j[k];
}
console.log('done', tot);
