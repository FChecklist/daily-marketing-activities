# KNOWLEDGE: dailymarketingactivities (v0.4.1, NOT deployed)

## What it is
One marketing engine on Cloudflare (free plan) that replaces the Google Sheet that froze at 3,142 rows: one D1 database `dailymarketing` (id in `wrangler.toml`), a Pages project `dailymarketingactivities` (-> dailymarketingactivities.pages.dev, created empty, no deployment yet), Pages Functions API under `/api`, and a plain static dashboard in `public/`. **Step 1 has no sending code.** Nothing leaves the system; mail templates and the sender come in step 2.

## Layout
- `migrations/0001_init.sql` schema. `functions/_lib/rules.js` pure rules. `store.js` D1 queries. `auth.js` login. `router.js` the full route table + page guard. `functions/_middleware.js` guards every request. `public/` dashboard. `scripts/` import tool. `test/` bun tests (D1 stand-in on bun:sqlite, no wrangler needed).

## Schema (UTC ISO text times)
`contacts` (email normalised + unique, domain, name, org, role, country, segment hoa_us|ca_india|hr_admin_india|placement_india|other, source_url, source_note, found_on, status new|queued|sent|replied|stopped|bounced|invalid, first_sent_at, last_sent_at, sender = FIRST sender (never changes), product games|townhall|dpdp|rajatsir, reply_count (human only), last_reply_at (human), lock_until = last_sent_at + 6 months, notes). Indexes: email (unique), status, segment, lock_until, sender, domain.
`sends`, `replies` (human|bounce|auto|stop), `activities` (day + key unique: target, done, evidence_url, status, problem), `videos`, `blogs`, `posts`, `import_log`, `audit_log` (no emails/tokens/mail text), `login_attempts`.

## Rules (owner, binding) and where they live
| Rule | Code | Proof |
|---|---|---|
| One mail per address per 6 months | `canSend` | rules.test, api.test |
| 2nd mail only after a HUMAN reply, only same (first) sender, one follow-up per reply | `canSend` | same |
| Reply asking to stop = stopped forever (also when posted as "human") | `recordReply`, `STOP_RE` | api.test |
| Bounced / invalid / stopped never re-sent | `canSend`, import cannot clear them | api.test |
| No unsubscribe line; plain text; exactly one plain url; max 10 lines; no my/we/our | `validateMail` | rules.test |
| lucifertech text / tina@ only for sender `tina`; owner name never in mails ("Rajat Sir" only for product rajatsir) | `validateMail` | rules.test, api.test |
| Dedupe by normalised email, keep best details, never overwrite reply/stop state | `importContacts` | api.test |
| Login needed for every page and API call | `router.guard/handle` | api.test |

**Mutation proof** (rule broken on purpose, tests turned red, rule restored): lock ignored 8 red; lock boundary 2; follow-up any sender 2; terminal ignored 6; unsubscribe allowed 2; lucifertech open 2; human-stop detection off 1; bounce no-op 3; import overwrites state 1; dedupe by raw email 1; auth made public 3. Full suite green again after each revert (53 tests).

## Login
Secret `OWNER_TOKEN` (Pages secret, 32+ chars, else every route answers 503). `POST /api/login {token}` -> cookie `__Host-dma` (HttpOnly, Secure, SameSite=Strict, 14 days, HMAC-signed with a key derived from the token, so changing the token logs everyone out). 5 wrong tries per IP (30 total) per 15 minutes -> 429. Token never in URLs, logs or responses. JSON content type required on writes. Pages: only `/login.html`, `/login.js`, `/style.css` are public.

## Deploy checklist (owner / BOSS, only after independent audit PASS)
1. `node scripts/gen-token.mjs` -> long token; keep it in the password manager.
2. `bunx wrangler d1 migrations apply dailymarketing --remote` (id and migrations_dir are already in `wrangler.toml`).
3. `bunx wrangler pages secret put OWNER_TOKEN --project-name dailymarketingactivities` (paste token).
4. `node scripts/sync-public.mjs`, then `bunx wrangler pages deploy public --project-name dailymarketingactivities --branch main`.
5. Check: `/` redirects to login; `/api/summary` without a cookie gives 401; log in; Today shows 17 tasks.
6. Then (separately approved) run the import tool with `--apply` on the real data, in chunks, DMA_URL and DMA_TOKEN set in the shell only.
## Rollback
Pages: dashboard > Deployments > roll back to a previous deployment (or delete the project; D1 is separate). D1: all writes are append/merge; take `wrangler d1 export dailymarketing --remote` before any bulk import. To lock everything at once: delete the `OWNER_TOKEN` secret (all routes answer 503).

## Known limits and decisions to confirm
- Daily register has 17 tasks (4 finds, 4 send runs, 4 videos, 4 blogs, social posts), not 13: the owner list was counted differently; change `DAILY_TASKS` in `rules.js` if a different list is wanted.
- Free plan allows 50 subrequests per call, so import is capped at 100 rows per request (the script chunks).
- Race: `recordSend` is guarded by an optimistic update, but the real sender (step 2) must call can-send then record each mail itself.
- Domain filter in the import tool is a placeholder list. The old tina rule "one line to stop" in OPERATIONS.md is overridden by the 27 Nov owner rule; validator forbids it.
- Dashboard "Today" uses the UTC date; IST day boundary is 5.5 hours earlier.

## v0.2.0: the ONE marketing database (owner order via BOSS)
Migration `0002_registry.sql` + `seed/0001_registry_seed.sql`. Generic tables keyed by activity/product, FKs, indexes on date/status, `deleted_at` soft delete, created/updated_at, `notes_json` for growth, `schema_version` (1 init, 2 registry).
Tables: `marketing_activities` (master list; NOT the v1 `activities`, which stays the per-day register), `rules` + `rule_versions` (every version kept), `timetable`, `checklists` + `checklist_items`, `playbooks` (what/how/when/where/why), `assets`, `accounts_access`, `channels`, `activity_runs` (failed runs listed first), plus v1 `audit_log`.
API: `GET/POST /api/reg/:table`, `POST /api/reg/:table/:id`, `POST /api/reg/:table/:id/delete`, `GET /api/export[?include=contacts]` (JSON backup; `node scripts/export.mjs out.json`), `GET /api/schema`. Dashboard tab **Registry** views and edits all of it (prompts, plain).
**Credentials:** nothing secret is stored. `accounts_access` keeps site, login id, machine/profile, the secret NAME (UPPER_SNAKE) and where it lives. Any value that looks like a token, password or long key is refused in every field of every table.
Seed: 20 activities, 8 rules (owner sources/dates), 20 timetable rows (time slots are PLACEHOLDERS, flagged in notes_json), 15 playbooks, 16 channels (social urls to_confirm), accounts/assets/checklists empty. Deploy adds one step after migrations: `bunx wrangler d1 execute dailymarketing --remote --file seed/0001_registry_seed.sql` (and the migrations file 0002 is applied by the same migrations command). Back up first with the export.

## v0.2.1: audit fixes and the step-2 contract
- RESERVE BEFORE SENDING (mandatory for step 2): the sender must call POST /api/sends (recordSend) FIRST. If it answers 200 the address is reserved (lock set); only then may the mail actually go out. If it answers 409/422 the mail must NOT be sent. Never send first and record later: the engine only records, it cannot stop a mailer that skips it. If the send then fails, record that via the reply/mark endpoints (bounce) rather than deleting the reservation.
- Secrets: every JSON body on every endpoint (except the login token itself) is scanned; anything that looks like a token, key, private key or "password: x" is refused with 422. Short plain passwords cannot be detected by patterns, so never type one into login_id, machine_profile or notes: store only the secret NAME and where it lives.
- Login: after 5 failures an IP is blocked for 15 min (even with the right token). A flood from many IPs only refuses wrong tokens; the correct token always works from a non-blocked IP.
- Known limits (accepted): logout clears the cookie only, a stolen cookie stays valid up to 14 days (rotate OWNER_TOKEN to log everyone out); schema_version rows are hand-maintained; soft-deleting a parent leaves its children. Before first deploy run `wrangler d1 migrations apply --local` once (audit gap).

## v0.3.0: the daily sender (step 2, not deployed)
`functions/_lib/sender.js` (selection, reservation, cap), `templates.js` (plain mails), `cf-email.js` (Cloudflare adapter), route `POST /api/send-run`. Tests: `test/sender.test.js`.
- Dry-run unless `SEND_ENABLED === "1"` (exact string). Dry-run reserves nothing and sends nothing; the response never contains addresses.
- Segment map: lisa=hoa_us, jia=ca_india, tina/tia=hr_admin_india, placement_india, other (split by contact id parity; a follow-up always goes to the contact's first sender).
- Env for live use: SEND_ENABLED, SEND_DOMAIN, DAILY_CAP (1-50, default 10), URL_GAMES, URL_TOWNHALL, URL_DPDP, URL_RAJATSIR, CF_ACCOUNT_ID, CF_EMAIL_TOKEN (secret). A contact whose product url is unset is skipped.
- Failed send: reservation stays (lock kept, row marked failed); never auto-retried. Decide a manual release rule with the owner before going live.
- Open before first live run: confirm the Cloudflare Email REST path, sender domain verification, real product urls, follow-up wording, and that the cap is counted per UTC day.

## v0.4.0: per-sender config, per-sender templates, classifier (not deployed)
- `config.js`: defaults tina=tina@lucifertech.com (google), tia=tia@corporatetambola.com (cloudflare), lisa/jia from=null (unknown; owner must set via SENDER_CONFIG). Live check `liveProblems` fails closed. Secrets stay Pages secrets (CF_ACCOUNT_ID, CF_EMAIL_TOKEN); SENDER_CONFIG holds no secrets.
- Example: `SENDER_CONFIG={"tia":{"enabled":true},"lisa":{"from":"<address>","enabled":true}}` plus SEND_ENABLED=1. Nothing is live until both are set.
- Classifier rules live in `classify.js` (domain / role / org / country evidence; India = country or .in domain). Heuristic, expect false positives; owner reviews counts before any apply step is built.
- Send URL path for Cloudflare Email is still unconfirmed against the real service.

## v0.4.1: brand products in the registry (not deployed)
- `registry.js` PRODUCT (marketing_activities.product): games, townhall, dpdp, rajatsir, all, housie, bingo, luckydraw, hoa, rwa, projexa, lucifer, veda. Owner-approved 4 Dec 2026.
- Still four products only for contacts/videos/blogs: `rules.js` PRODUCTS and the `product` CHECKs in `migrations/0001_init.sql` (contacts, videos, blogs). Widening those needs a new reviewed migration; none written.
