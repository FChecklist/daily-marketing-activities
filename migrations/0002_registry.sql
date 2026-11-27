-- v2: the ONE marketing database. Generic registry tables keyed by activity/product, soft delete, JSON notes for growth.
-- NOTE: the v1 table `activities` stays the DAILY REGISTER (one row per day + key). The master list of activities is `marketing_activities`.
-- NEVER store passwords, tokens or keys here: accounts_access keeps only the NAME of the secret and where it lives.
CREATE TABLE schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
INSERT INTO schema_version VALUES (1, 'init: email engine', strftime('%Y-%m-%dT%H:%M:%fZ','now'));
INSERT INTO schema_version VALUES (2, 'registry: activities, rules, timetable, checklists, playbooks, assets, accounts, channels, runs', strftime('%Y-%m-%dT%H:%M:%fZ','now'));

CREATE TABLE marketing_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE CHECK (key GLOB '[a-z0-9_]*'),
  name TEXT NOT NULL, product TEXT, channel TEXT, owner_role TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','planned','retired')),
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_ma_product ON marketing_activities(product);
CREATE INDEX idx_ma_status ON marketing_activities(status);

CREATE TABLE rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_key TEXT NOT NULL UNIQUE,
  text TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT 'global' CHECK (scope IN ('global','product','channel')),
  scope_ref TEXT,                       -- product or channel name when scope is not global
  source TEXT NOT NULL,                 -- e.g. "owner 2026-11-27"
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1,
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_rules_active ON rules(active);
CREATE INDEX idx_rules_scope ON rules(scope, scope_ref);

CREATE TABLE rule_versions (   -- every version incl. the current one
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rule_id INTEGER NOT NULL REFERENCES rules(id),
  version INTEGER NOT NULL, text TEXT NOT NULL, scope TEXT NOT NULL, scope_ref TEXT, source TEXT NOT NULL,
  active INTEGER NOT NULL, changed_at TEXT NOT NULL, UNIQUE (rule_id, version)
);

CREATE TABLE timetable (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES marketing_activities(id),
  cadence TEXT NOT NULL CHECK (cadence IN ('daily','weekly','monthly','once')),
  time_ist TEXT, days TEXT,             -- "HH:MM" IST; days e.g. "daily" or "Mon,Thu"
  next_run TEXT, last_run TEXT, last_result TEXT,
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_tt_activity ON timetable(activity_id);
CREATE INDEX idx_tt_next ON timetable(next_run);

CREATE TABLE checklists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES marketing_activities(id),
  day TEXT NOT NULL,
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (activity_id, day)
);
CREATE INDEX idx_cl_day ON checklists(day);

CREATE TABLE checklist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  checklist_id INTEGER NOT NULL REFERENCES checklists(id),
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  evidence_url TEXT, evidence_path TEXT, done_by TEXT, done_at TEXT,
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_cli_checklist ON checklist_items(checklist_id);
CREATE INDEX idx_cli_done ON checklist_items(done);

CREATE TABLE playbooks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES marketing_activities(id),
  what_to_do TEXT, how_to_do TEXT, when_to_do TEXT, where_to_do TEXT, why_to_do TEXT,   -- how_to_do = numbered steps
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_pb_activity ON playbooks(activity_id);

CREATE TABLE assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER REFERENCES marketing_activities(id),
  path_or_url TEXT NOT NULL, kind TEXT, repo TEXT, notes TEXT,
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_assets_activity ON assets(activity_id);

CREATE TABLE accounts_access (   -- WHERE a credential lives, never the credential
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  site TEXT NOT NULL, login_id TEXT, machine_profile TEXT,
  secret_name TEXT,                                   -- NAME of the GitHub secret / env var / vault entry
  secret_location TEXT CHECK (secret_location IS NULL OR secret_location IN ('github_secret','env_var','password_manager','cloudflare_secret','other')),
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_aa_site ON accounts_access(site);

CREATE TABLE channels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product TEXT NOT NULL, platform TEXT NOT NULL, url TEXT,
  status TEXT NOT NULL DEFAULT 'to_confirm' CHECK (status IN ('live','planned','to_confirm','retired')),
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE (product, platform)
);
CREATE INDEX idx_ch_status ON channels(status);

CREATE TABLE activity_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  activity_id INTEGER NOT NULL REFERENCES marketing_activities(id),
  started_at TEXT NOT NULL, ended_at TEXT,
  count_done INTEGER NOT NULL DEFAULT 0, count_error INTEGER NOT NULL DEFAULT 0, errors TEXT,
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running','ok','partial','failed')),
  notes_json TEXT, deleted_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_runs_activity ON activity_runs(activity_id);
CREATE INDEX idx_runs_started ON activity_runs(started_at);
CREATE INDEX idx_runs_status ON activity_runs(status);
