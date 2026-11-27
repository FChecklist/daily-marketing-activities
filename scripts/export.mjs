// Backup: node scripts/export.mjs out.json [--contacts]   (needs DMA_URL and DMA_TOKEN in the shell only)
import { writeFileSync } from 'node:fs';
const [out, flag] = process.argv.slice(2);
const base = process.env.DMA_URL, token = process.env.DMA_TOKEN;
if (!out || !base || !token) { console.error('usage: node scripts/export.mjs out.json [--contacts]; DMA_URL and DMA_TOKEN required'); process.exit(2); }
const l = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
if (!l.ok) { console.error(`login failed (${l.status})`); process.exit(1); }
const r = await fetch(`${base}/api/export${flag === '--contacts' ? '?include=contacts' : ''}`, { headers: { Cookie: l.headers.get('set-cookie').split(';')[0] } });
if (!r.ok) { console.error(`export failed (${r.status})`); process.exit(1); }
writeFileSync(out, JSON.stringify(await r.json(), null, 1));
console.log('saved', out);
