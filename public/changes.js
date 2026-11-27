fetch('/CHANGELOG.txt').then((r) => r.text()).then((t) => { document.getElementById('c').textContent = t; });
fetch('/version.json').then((r) => r.json()).then((v) => { document.getElementById('v').textContent = `v${v.version}`; });
