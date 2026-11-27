-- dailymarketing D1 schema v1 (step 1). All times are UTC ISO-8601 text (YYYY-MM-DDTHH:MM:SS.sssZ).
CREATE TABLE contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE CHECK (email = lower(email) AND instr(email,'@') > 1),
  domain TEXT NOT NULL,
  name TEXT, org TEXT, role TEXT, country TEXT,
  segment TEXT NOT NULL DEFAULT 'other' CHECK (segment IN ('hoa_us','ca_india','hr_admin_india','placement_india','other')),
  source_url TEXT, source_note TEXT, found_on TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','queued','sent','replied','stopped','bounced','invalid')),
  first_sent_at TEXT, last_sent_at TEXT,
  sender TEXT CHECK (sender IS NULL OR sender IN ('tina','tia','lisa','jia','rina')),  -- sender of the FIRST mail; never changes
  product TEXT CHECK (product IS NULL OR product IN ('games','townhall','dpdp','rajatsir')),
  reply_count INTEGER NOT NULL DEFAULT 0,   -- human replies only
  last_reply_at TEXT,                        -- last human reply
  lock_until TEXT,                           -- last_sent_at + 6 months
  notes TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX idx_contacts_status ON contacts(status);
CREATE INDEX idx_contacts_segment ON contacts(segment);
CREATE INDEX idx_contacts_lock_until ON contacts(lock_until);
CREATE INDEX idx_contacts_sender ON contacts(sender);
CREATE INDEX idx_contacts_domain ON contacts(domain);

CREATE TABLE sends (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  sender TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('first','followup')),
  subject TEXT NOT NULL, body_hash TEXT NOT NULL,
  sent_at TEXT NOT NULL, provider_id TEXT,
  result TEXT NOT NULL CHECK (result IN ('ok','failed'))
);
CREATE INDEX idx_sends_contact ON sends(contact_id);
CREATE INDEX idx_sends_sent_at ON sends(sent_at);

CREATE TABLE replies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  contact_id INTEGER NOT NULL REFERENCES contacts(id),
  received_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human','bounce','auto','stop')),
  snippet TEXT
);
CREATE INDEX idx_replies_contact ON replies(contact_id);
CREATE INDEX idx_replies_received ON replies(received_at);

CREATE TABLE activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL, activity_key TEXT NOT NULL,
  target INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0,
  evidence_url TEXT,
  status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','doing','done','blocked')),
  problem TEXT, updated_at TEXT NOT NULL,
  UNIQUE (day, activity_key)
);

CREATE TABLE videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL,
  product TEXT NOT NULL CHECK (product IN ('games','townhall','dpdp','rajatsir')),
  title TEXT NOT NULL, duration_s INTEGER,
  linkedin_url TEXT, youtube_url TEXT, facebook_url TEXT, site_url TEXT, tags TEXT, seo_note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_videos_day ON videos(day);

CREATE TABLE blogs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL,
  product TEXT NOT NULL CHECK (product IN ('games','townhall','dpdp','rajatsir')),
  title TEXT NOT NULL, word_count INTEGER, url TEXT, tags TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_blogs_day ON blogs(day);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL, url TEXT, posted_at TEXT NOT NULL,
  ref_type TEXT, ref_id INTEGER, note TEXT
);
CREATE INDEX idx_posts_posted ON posts(posted_at);

CREATE TABLE import_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, source TEXT,
  received INTEGER NOT NULL, inserted INTEGER NOT NULL, merged INTEGER NOT NULL,
  unchanged INTEGER NOT NULL, rejected INTEGER NOT NULL
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL,
  actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT     -- never store emails, tokens or mail text here
);

CREATE TABLE login_attempts (ip_hash TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX idx_login_attempts ON login_attempts(ip_hash, at);
