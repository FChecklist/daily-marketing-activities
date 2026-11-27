# Changelog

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
