# Changelog

## 0.4.1 - 2026-12-04
Owner-approved 4 Dec 2026. Not deployed.
- Registry: marketing_activities.product now also accepts housie, bingo, luckydraw, hoa, rwa, projexa, lucifer, veda (existing games, townhall, dpdp, rajatsir, all kept). D1 already holds rows with some of these, which the Registry tab could not edit or create before.
- The dashboard reads the list from /api/schema, so no separate UI list changed.
- Not changed: the contacts/videos/blogs product lists (rules.js PRODUCTS and the CHECK constraints in migrations/0001_init.sql) stay games, townhall, dpdp, rajatsir. Widening them needs a reviewed DB migration.

## 0.4.0 - 2026-11-28
Fixes the three blockers found at the 0.3.0 deploy. Not deployed; sending stays OFF.
- Per-sender config (functions/_lib/config.js): from address, provider (cloudflare|google), product, daily cap (default 10) and an `enabled` flag for EACH sender; override with env SENDER_CONFIG (JSON). SEND_DOMAIN is gone. Live needs SEND_ENABLED exactly "1" AND that sender enabled:true. Missing from address, unknown provider, missing CF_ACCOUNT_ID / CF_EMAIL_TOKEN, missing product url, bad config JSON, domain mismatch: refused with the reason list (HTTP 409) BEFORE anything is reserved. tina (Google) is refused: no Google send adapter exists. lisa/jia from addresses are unknown and stay unset.
- One plain template per sender: tina = Lucifertech custom software for HR/Admin, tia = Corporate Tambola games, lisa = Townhall for HOA USA, jia = DPDP for CA firms. One url, no unsubscribe line, no agree wording, under 200 words. New env URL_LUCIFERTECH.
- tina and tia now mail only segment hr_admin_india (before: also 'other', which would mail unclassified people).
- Dry-run segment classifier: GET /api/classify (paged) and scripts/classify.mjs. Counts only, changes nothing, excludes blocked, replied and 6-month-locked contacts. No apply step exists yet; that needs a separate reviewed change.

## 0.3.0 - 2026-11-28
Step 2: the daily sender (NOT deployed, nothing sent).
- POST /api/send-run {sender, limit?} picks today's eligible contacts for tina, tia, lisa (HOA USA, Townhall) or jia (CA firms India, DPDP), at most DAILY_CAP per sender per UTC day (default 10).
- DRY-RUN by default. Real sending only when env SEND_ENABLED is exactly "1" (needs SEND_DOMAIN, URL_GAMES/TOWNHALL/DPDP/RAJATSIR, CF_ACCOUNT_ID, secret CF_EMAIL_TOKEN).
- Reserve-before-send: recordSend (sets the 6-month lock) runs first; the mailer is called only if it said yes; a failed send keeps the lock and is marked failed.
- Plain templates, one url, no unsubscribe line, checked by validateMail. Cloudflare Email adapter refuses unless the flag is "1".
- Follow-ups only after a human reply and only from the first sender. tina and tia split the general pool by contact id.

## 0.2.1 - 2026-11-27
Fixes from the independent audit of PR #1.
- M1: the no-secrets guard now covers EVERY endpoint (contacts import, replies, sends, videos, blogs, posts, daily activity), not only the registry. Refused with 422; the response names the field path, never the value.
- M2: the global login-failure cap no longer blocks the correct token (30 bad logins from many IPs cannot lock the owner out). A failing IP is still blocked after 5.
- M3: KNOWLEDGE.md now states that the sender must reserve with POST /api/sends BEFORE sending (step 2).
- L1 prototype keys (constructor, __proto__) on /api/reg now answer 404. L2 malformed %-encoding answers 404, not a crash. L3 declared Content-Length checked before reading the body. L7 release date corrected.

## 0.2.0 - 2026-11-28
One database for ALL marketing activities (owner order via BOSS). Migration 0002 + seed/0001_registry_seed.sql.
- New tables: marketing_activities, rules (+rule_versions history), timetable, checklists, checklist_items, playbooks, assets, accounts_access (secret NAMES only), channels, activity_runs, schema_version.
- Generic API /api/reg/:table (list, create, update, soft delete), /api/export (JSON backup), /api/schema.
- Credentials are refused everywhere (tokens, passwords, long key-like strings).
- Dashboard: new Registry tab to view and edit. Email 6-month lock unchanged.

## 0.1.0 - 2026-11-27
Step 1 (not deployed): D1 schema, rules in code and tests, Pages Functions API, owner login, plain dashboard, import tool (dry-run), docs.
- 6-month lock per address; one follow-up only after a human reply and only from the first sender.
- Stop, bounce and invalid are forever. No unsubscribe line allowed in any mail. lucifertech text only for the tina sender.
- No sending code. Nothing leaves the system.
