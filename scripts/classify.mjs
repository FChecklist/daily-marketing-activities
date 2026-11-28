// Dry-run segment classifier client: node scripts/classify.mjs   (DMA_URL and DMA_TOKEN set in the shell only)
// Pages through GET /api/classify and prints COUNTS ONLY. It never changes any contact.
const url = process.env.DMA_URL, token = process.env.DMA_TOKEN;
if (!url || !token) { console.error('Set DMA_URL and DMA_TOKEN in the shell.'); process.exit(2); }
const lr = await fetch(`${url}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
if (!lr.ok) { console.error('login failed'); process.exit(1); }
const cookie = lr.headers.get('set-cookie').split(';')[0];
const total = { scanned: 0, proposed: {}, excluded: {} };
const add = (a, b) => { for (const [k, v] of Object.entries(b)) a[k] = (a[k] || 0) + v; };
let after = 0;
for (;;) {
  const r = await (await fetch(`${url}/api/classify?after_id=${after}&limit=2000`, { headers: { Cookie: cookie } })).json();
  if (r.error) { console.error('error', r.error); process.exit(1); }
  total.scanned += r.scanned; add(total.proposed, r.proposed); add(total.excluded, r.excluded);
  after = r.next_after_id;
  if (r.done) break;
}
console.log(JSON.stringify({ dry_run: true, changed: 0, ...total }, null, 2));
