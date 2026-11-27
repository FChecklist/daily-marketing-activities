document.getElementById('f').addEventListener('submit', async (e) => {
  e.preventDefault();
  const m = document.getElementById('m'); m.textContent = '';
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: document.getElementById('t').value }) });
  if (r.ok) location.href = '/'; else m.textContent = r.status === 429 ? 'Too many tries. Please wait 15 minutes.' : 'That token is not right.';
});
