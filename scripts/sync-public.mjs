// Copies the canonical version.json and CHANGELOG.md into public/ (served behind login).
import { copyFileSync } from 'node:fs';
copyFileSync('version.json', 'public/version.json');
copyFileSync('CHANGELOG.md', 'public/CHANGELOG.txt');
console.log('public/ synced');
