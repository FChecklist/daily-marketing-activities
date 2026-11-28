// Cloudflare Email Service send adapter. NEVER called for real unless env.SEND_ENABLED === '1'.
// Needs env: CF_ACCOUNT_ID, CF_EMAIL_TOKEN (secret), SEND_DOMAIN. `fetchFn` is injectable for tests.
// NOTE: the REST path below follows Cloudflare's Email Sending API shape and must be confirmed at the first live trial.
export const sendEnabled = (env) => !!env && env.SEND_ENABLED === '1';

export function makeCloudflareMailer(env, fetchFn = fetch) {
  return async function send({ from, to, subject, text }) {
    if (!sendEnabled(env)) throw new Error('sending_disabled');
    if (!env.CF_ACCOUNT_ID || !env.CF_EMAIL_TOKEN) throw new Error('cf_email_not_configured');
    const res = await fetchFn(`https://api.cloudflare.com/client/v4/accounts/${env.CF_ACCOUNT_ID}/email/sending/send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.CF_EMAIL_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, text }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.success === false) throw new Error(`cf_email_http_${res.status}`);
    return { provider_id: String(j.result?.id || j.result?.message_id || '').slice(0, 100) || null };
  };
}
