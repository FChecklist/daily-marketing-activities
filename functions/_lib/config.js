// Per-sender sending config. Defaults are documented owner facts; anything unknown stays null and FAILS CLOSED in live mode.
// Override per sender with env SENDER_CONFIG = JSON {"lisa":{"from":"...","enabled":true,"cap":10}, ...} (plain, no secrets).
// Secrets (CF_ACCOUNT_ID, CF_EMAIL_TOKEN) are separate Pages secrets and are never part of this config.
export const PROVIDERS = ['cloudflare', 'google'];
export const DEFAULT_CAP = 10;

// tina = Google Workspace (LUCIFERTECH keeps its own mailbox), others = Cloudflare Email (owner 17 Nov 2026).
// lisa and jia: from addresses are NOT recorded anywhere yet -> null (live send refused until the owner sets them).
export const SENDER_DEFAULTS = {
  tina: { from: 'tina@lucifertech.com', provider: 'google', product: null, url_env: 'URL_LUCIFERTECH', segments: ['hr_admin_india'], cap: DEFAULT_CAP, enabled: false },
  tia: { from: 'tia@corporatetambola.com', provider: 'cloudflare', product: 'games', url_env: 'URL_GAMES', segments: ['hr_admin_india'], cap: DEFAULT_CAP, enabled: false },
  lisa: { from: null, provider: 'cloudflare', product: 'townhall', url_env: 'URL_TOWNHALL', segments: ['hoa_us'], cap: DEFAULT_CAP, enabled: false },
  jia: { from: null, provider: 'cloudflare', product: 'dpdp', url_env: 'URL_DPDP', segments: ['ca_india'], cap: DEFAULT_CAP, enabled: false },
};
const ADDR_RE = /^[a-z0-9._%+-]{1,64}@((?:[a-z0-9-]+\.)+[a-z]{2,24})$/i;
const OVERRIDABLE = ['from', 'domain', 'provider', 'product', 'cap', 'enabled'];

export function senderConfig(env, sender) {
  const base = SENDER_DEFAULTS[sender];
  if (!base) return null;
  let o = {};
  try { const all = env.SENDER_CONFIG ? JSON.parse(env.SENDER_CONFIG) : {}; if (all && typeof all[sender] === 'object' && all[sender]) o = all[sender]; } catch { o = { _bad_json: true }; }
  const cfg = { ...base };
  for (const k of OVERRIDABLE) if (k in o) cfg[k] = o[k];
  if (cfg.cap === undefined || cfg.cap === base.cap) { const g = Number(env.DAILY_CAP); if (Number.isInteger(g) && g > 0) cfg.cap = g; }
  cfg.cap = Number.isInteger(cfg.cap) && cfg.cap > 0 ? Math.min(cfg.cap, 50) : DEFAULT_CAP;
  cfg.enabled = cfg.enabled === true;
  cfg._bad_json = !!o._bad_json;
  return cfg;
}

/** Live-send readiness check. Fails closed: returns the list of problems; empty list = ready. Never invents a value. */
export function liveProblems(env, cfg) {
  const p = [];
  if (cfg._bad_json) p.push('sender_config_json_invalid');
  const m = typeof cfg.from === 'string' ? cfg.from.match(ADDR_RE) : null;
  if (!m) p.push('from_address_not_configured');
  else if (cfg.domain && cfg.domain.toLowerCase() !== m[1].toLowerCase()) p.push('domain_does_not_match_from');
  if (!PROVIDERS.includes(cfg.provider)) p.push('provider_unknown');
  else if (cfg.provider === 'google') p.push('provider_google_not_implemented'); // no Google send adapter yet; do not guess one
  else if (!env.CF_ACCOUNT_ID || !env.CF_EMAIL_TOKEN) p.push('cloudflare_credentials_missing');
  if (!env[cfg.url_env]) p.push(`product_url_missing_${cfg.url_env}`);
  return p;
}
