// Plain dashboard. All data is inserted with textContent (never raw HTML), so stored text cannot run as script.
const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'onclick' || k === 'onchange') e[k] = v; else if (v != null) e.setAttribute(k, v); }
  for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
};
const api = async (p, opt) => {
  const r = await fetch(p, opt);
  if (r.status === 401 || r.status === 503) { location.href = '/login.html'; throw new Error('login'); }
  return r.json();
};
const post = (p, b) => api(p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const link = (u) => (u && /^https?:\/\//.test(u) ? h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, 'open') : '');
const table = (cols, rows, cell) => h('div', { class: 'table-wrap' }, h('table', {}, h('tr', {}, cols.map((c) => h('th', {}, c))), rows.map((r) => h('tr', {}, cell(r).map((x) => h('td', {}, x))))));

const bar = (r) => { const i = h('i'); i.style.width = `${Math.min(100, r.target ? (100 * r.done) / r.target : 0)}%`; return i; }; // CSSOM, allowed by CSP
const TABS = ['Today', 'Contacts', 'Replies', 'Sends', 'Videos', 'Blogs', 'Posts', 'Bounces', 'Registry'];
let tab = 'Today';
const state = { q: '', segment: '', status: '', sender: '' };

async function top() {
  const s = await api('/api/summary'); window.__s = s;
  const card = (t, v, c = '') => h('div', { class: 'card' }, h('b', { class: c }, v), t);
  $('top').replaceChildren(
    card('Contacts', s.contacts_total), card('Mails sent', s.sends_total), card('Sent today', s.sends_today),
    card('Human replies', s.human_replies),
    card('Bounce share (all)', pct(s.bounce_share_all), s.bounce_share_all > 0.05 ? 'bad' : 'good'),
    card('Bounce share (last 100)', pct(s.bounce_share_last100), s.bounce_share_last100 > 0.05 ? 'bad' : 'good'));
}

const REG = ['marketing_activities', 'rules', 'timetable', 'playbooks', 'checklists', 'checklist_items', 'activity_runs', 'channels', 'assets', 'accounts_access'];
let regTable = 'marketing_activities';
async function regEdit(spec, row) {
  const body = {};
  for (const c of spec.filter((x) => x.type !== 'j')) {
    const cur = row ? row[c.name] : '';
    const v = prompt(`${c.name}${c.values ? ' (' + c.values.join('/') + ')' : ''}${c.required ? ' *' : ''}`, cur == null ? '' : String(cur));
    if (v === null) return;
    if (row ? v !== String(cur ?? '') : v !== '') body[c.name] = ['fk', 'n', 'i', 'b'].includes(c.type) && v !== '' ? Number(v) : v;
  }
  const r = await post(row ? `/api/reg/${regTable}/${row.id}` : `/api/reg/${regTable}`, body);
  if (r.error) alert(`Not saved: ${r.error} ${(r.problems || []).join(', ')}`);
  render();
}
const views = {
  async Registry() {
    const sch = (await api('/api/schema')).tables[regTable];
    const { rows } = await api(`/api/reg/${regTable}`);
    const cols = ['id', ...sch.map((c) => c.name).filter((n) => n !== 'notes_json')];
    const sel = h('select', { onchange: (e) => { regTable = e.target.value; render(); }, 'aria-label': 'table' }, REG.map((t) => h('option', { value: t, selected: t === regTable ? '' : null }, t)));
    return [h('h2', {}, 'Registry (all marketing activities)'), h('div', { class: 'filters' }, sel, h('button', { class: 'primary', onclick: () => regEdit(sch, null) }, 'Add'), h('a', { href: '/api/export' }, 'Download backup (JSON)')),
      table([...cols, ''], rows, (r) => [...cols.map((c) => r[c]), h('span', {}, h('button', { onclick: () => regEdit(sch, r) }, 'Edit'), ' ', h('button', { onclick: async () => { if (confirm('Remove this row? (kept in history)')) { await post(`/api/reg/${regTable}/${r.id}/delete`, {}); render(); } } }, 'Remove'))])];
  },
  async Today() {
    const day = new Date().toISOString().slice(0, 10);
    const { rows } = await api(`/api/activities?day=${day}`);
    return [h('h2', {}, `Today ${day} (UTC)`), table(['Task', 'Target', 'Done', 'Progress', 'Status', 'Problem', 'Proof', ''], rows, (r) => [
      r.label, r.target, r.done,
      h('div', { class: 'bar' }, bar(r)),
      r.status, r.problem ? h('span', { class: 'warn' }, r.problem) : '', link(r.evidence_url),
      h('button', { onclick: async () => {
        const done = prompt(`How many are done for "${r.label}"?`, String(r.done)); if (done === null) return;
        const problem = prompt('Any problem? (leave empty if none)', r.problem || '');
        const evidence_url = prompt('Link as proof (optional)', r.evidence_url || '');
        const n = parseInt(done, 10);
        await post('/api/activities', { day, activity_key: r.activity_key, done: n, status: n >= r.target ? 'done' : n > 0 ? 'doing' : 'todo', problem: problem || null, evidence_url: evidence_url || null });
        render();
      } }, 'Update'),
    ])];
  },
  async Contacts() {
    const qs = new URLSearchParams(Object.entries(state).filter(([, v]) => v)).toString();
    const d = await api(`/api/contacts?${qs}&limit=100`);
    const sel = (key, opts) => h('select', { onchange: (e) => { state[key] = e.target.value; render(); }, 'aria-label': key }, [h('option', { value: '' }, `all ${key}`), ...opts.map((o) => h('option', { value: o, selected: state[key] === o ? '' : null }, o))]);
    const search = h('input', { type: 'search', placeholder: 'Search email, name, org', value: state.q });
    search.onkeydown = (e) => { if (e.key === 'Enter') { state.q = search.value; render(); } };
    const s = window.__s || {};
    return [h('h2', {}, `Contacts (${d.total})`),
      h('p', {}, Object.entries(s.by_segment || {}).map(([k, v]) => `${k}: ${v}`).join(' · ')),
      h('div', { class: 'filters' }, search, sel('segment', ['hoa_us', 'ca_india', 'hr_admin_india', 'placement_india', 'other']), sel('status', ['new', 'queued', 'sent', 'replied', 'stopped', 'bounced', 'invalid']), sel('sender', ['tina', 'tia', 'lisa', 'jia', 'rina'])),
      table(['Email', 'Name', 'Org', 'Segment', 'Status', 'Sender', 'Last sent', 'Locked until'], d.rows, (r) => [r.email, r.name, r.org, r.segment, r.status, r.sender, (r.last_sent_at || '').slice(0, 10), (r.lock_until || '').slice(0, 10)])];
  },
  async Replies() { const { rows } = await api('/api/replies'); return [h('h2', {}, 'Replies'), table(['When', 'Email', 'Kind', 'Text'], rows, (r) => [r.received_at.slice(0, 16), r.email, r.kind, r.snippet])]; },
  async Sends() { const { rows } = await api('/api/sends'); return [h('h2', {}, 'Sends'), table(['When', 'Email', 'Sender', 'Kind', 'Subject', 'Result'], rows, (r) => [r.sent_at.slice(0, 16), r.email, r.sender, r.kind, r.subject, r.result])]; },
  async Videos() { const { rows } = await api('/api/videos'); return [h('h2', {}, 'Videos'), table(['Day', 'Product', 'Title', 'Links'], rows, (r) => [r.day, r.product, r.title, [r.linkedin_url, r.youtube_url, r.facebook_url, r.site_url].map(link)])]; },
  async Blogs() { const { rows } = await api('/api/blogs'); return [h('h2', {}, 'Blogs'), table(['Day', 'Product', 'Title', 'Words', 'Link'], rows, (r) => [r.day, r.product, r.title, r.word_count, link(r.url)])]; },
  async Posts() { const { rows } = await api('/api/posts'); return [h('h2', {}, 'Social posts'), table(['When', 'Platform', 'Link', 'Note'], rows, (r) => [r.posted_at.slice(0, 16), r.platform, link(r.url), r.note])]; },
  async Bounces() {
    const s = window.__s; const c = await api('/api/counts');
    return [h('h2', {}, 'Bounce share'),
      h('p', {}, `All mails: ${pct(s.bounce_share_all)}. Last ${s.last100_count} mails: ${pct(s.bounce_share_last100)}. Safety line is 5%.`),
      h('h2', {}, 'Mails per day, sender and segment'),
      table(['Day', 'Sender', 'Segment', 'Mails'], c.sends_by_day, (r) => [r.day, r.sender, r.segment, r.n]),
      h('h2', {}, 'Contacts added per day'),
      table(['Day', 'Segment', 'Added'], c.contacts_added_by_day, (r) => [r.day, r.segment, r.n])];
  },
};

async function render() {
  $('nav').replaceChildren(...TABS.map((t) => h('button', { class: t === tab ? 'on' : '', onclick: () => { tab = t; render(); } }, t)));
  try { await top(); $('main').replaceChildren(...(await views[tab]())); } catch (e) { if (e.message !== 'login') $('main').textContent = 'Something went wrong. Please refresh.'; }
}
$('out').onclick = async (e) => { e.preventDefault(); await post('/api/logout', {}); location.href = '/login.html'; };
fetch('/version.json').then((r) => r.json()).then((v) => { $('ver').textContent = `v${v.version}`; });
render();
