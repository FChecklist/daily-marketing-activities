// Owner login: one long random token (Pages secret OWNER_TOKEN) -> signed HttpOnly session cookie.
// Fails CLOSED: no/short token configured means every protected route answers 503.
const enc = new TextEncoder();
export const COOKIE = '__Host-dma';
export const SESSION_SECONDS = 14 * 86400;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_IP = 5;
const MAX_FAILS_GLOBAL = 30;

const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

export function authConfigured(env) {
  return typeof env.OWNER_TOKEN === 'string' && env.OWNER_TOKEN.length >= 32;
}

async function sha256(s) {
  return crypto.subtle.digest('SHA-256', enc.encode(s));
}

export async function safeEqual(a, b) {
  const x = new Uint8Array(await sha256(`a:${a}`));
  const y = new Uint8Array(await sha256(`a:${b}`));
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

async function hmac(env, payload) {
  const key = await crypto.subtle.importKey('raw', await sha256(`dma-session-v1:${env.OWNER_TOKEN}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(payload)));
}

export async function issueSession(env, nowMs) {
  const exp = Math.floor(nowMs / 1000) + SESSION_SECONDS;
  const nonce = hex(crypto.getRandomValues(new Uint8Array(16)));
  const p = `v1.${exp}.${nonce}`;
  return `${p}.${await hmac(env, p)}`;
}

export function sessionCookie(value) {
  return `${COOKIE}=${value}; Path=/; Max-Age=${SESSION_SECONDS}; HttpOnly; Secure; SameSite=Strict`;
}
export function clearCookie() {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

function readCookie(request) {
  const h = request.headers.get('Cookie') || '';
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return null;
}

export async function verifySession(request, env, nowMs) {
  if (!authConfigured(env)) return false;
  const v = readCookie(request);
  if (!v) return false;
  const parts = v.split('.');
  if (parts.length !== 4 || parts[0] !== 'v1') return false;
  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp * 1000 < nowMs) return false;
  return safeEqual(await hmac(env, parts.slice(0, 3).join('.')), parts[3]);
}

async function ipHash(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  return hex(await sha256(`ip:${env.OWNER_TOKEN}:${ip}`)).slice(0, 24);
}

/** Returns {status, cookie?, error?}. Never logs or echoes the token. */
export async function attemptLogin(db, env, request, token, nowMs) {
  if (!authConfigured(env)) return { status: 503, error: 'auth_not_configured' };
  const nowIso = new Date(nowMs).toISOString();
  const since = new Date(nowMs - WINDOW_MS).toISOString();
  const h = await ipHash(request, env);
  await db.prepare('DELETE FROM login_attempts WHERE at < ?').bind(new Date(nowMs - 86400000).toISOString()).run();
  const mine = (await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE ip_hash = ? AND at > ?').bind(h, since).first()).n;
  const all = (await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE at > ?').bind(since).first()).n;
  // A failing source (same IP) is blocked, correct token or not. The global cap only refuses WRONG tokens,
  // so a flood from many IPs can never lock the owner out (audit M2).
  if (mine >= MAX_FAILS_PER_IP) return { status: 429, error: 'too_many_attempts' };
  const good = typeof token === 'string' && token.length > 0 && token.length < 500 && (await safeEqual(token, env.OWNER_TOKEN));
  if (!good && all >= MAX_FAILS_GLOBAL) return { status: 429, error: 'too_many_attempts' };
  if (good) {
    await db.prepare('DELETE FROM login_attempts WHERE ip_hash = ?').bind(h).run();
    return { status: 200, cookie: sessionCookie(await issueSession(env, nowMs)) };
  }
  await db.prepare('INSERT INTO login_attempts (ip_hash, at) VALUES (?, ?)').bind(h, nowIso).run();
  return { status: 401, error: 'bad_token' };
}
