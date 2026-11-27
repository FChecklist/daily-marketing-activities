-- Seed for the registry (idempotent: INSERT OR IGNORE keyed by key). Apply AFTER migrations:
--   bunx wrangler d1 execute dailymarketing --remote --file seed/0001_registry_seed.sql
-- No passwords, tokens or real mail addresses here. Time slots are PLACEHOLDERS until the owner confirms (flagged in notes_json).

INSERT OR IGNORE INTO marketing_activities (key,name,product,channel,owner_role,status,created_at,updated_at)
SELECT key,name,product,channel,owner_role,status,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'find_hoa_us' AS key,'Find 50 HOA contacts (USA)' AS name,'townhall' AS product,'email' AS channel,'BOSS' AS owner_role,'active' AS status UNION ALL
  SELECT 'find_ca_india','Find 50 CA firms (India)','dpdp','email','BOSS','active' UNION ALL
  SELECT 'find_hr_admin_india','Find 50 HR/Admin contacts (India)','games','email','BOSS','active' UNION ALL
  SELECT 'find_placement_india','Find 50 placement/incubation cells','rajatsir','email','BOSS','active'
);

INSERT OR IGNORE INTO marketing_activities (key,name,product,channel,owner_role,status,created_at,updated_at)
SELECT key,name,product,channel,owner_role,status,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'send_hoa_us' AS key,'Send run: HOA USA (sender lisa)' AS name,'townhall' AS product,'email' AS channel,'BOSS' AS owner_role,'active' AS status UNION ALL
  SELECT 'send_ca_india','Send run: CA firms (sender jia)','dpdp','email','BOSS','active' UNION ALL
  SELECT 'send_hr_admin_india','Send run: HR/Admin (games)','games','email','BOSS','active' UNION ALL
  SELECT 'send_placement_india','Send run: placement cells','rajatsir','email','BOSS','active'
);

INSERT OR IGNORE INTO marketing_activities (key,name,product,channel,owner_role,status,created_at,updated_at)
SELECT key,name,product,channel,owner_role,status,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'video_games' AS key,'Daily 15 s video: games' AS name,'games' AS product,'video' AS channel,'BOSS' AS owner_role,'active' AS status UNION ALL
  SELECT 'video_townhall','Daily 15 s video: Townhall','townhall','video','BOSS','active' UNION ALL
  SELECT 'video_rajatsir','Daily 15 s video: Rajat Sir','rajatsir','video','BOSS','active' UNION ALL
  SELECT 'video_dpdp','Daily 15 s video: DPDP','dpdp','video','BOSS','active'
);

INSERT OR IGNORE INTO marketing_activities (key,name,product,channel,owner_role,status,created_at,updated_at)
SELECT key,name,product,channel,owner_role,status,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'blog_games' AS key,'Daily blog (200 words): games' AS name,'games' AS product,'blog' AS channel,'BOSS' AS owner_role,'active' AS status UNION ALL
  SELECT 'blog_townhall','Daily blog (200 words): Townhall','townhall','blog','BOSS','active' UNION ALL
  SELECT 'blog_rajatsir','Daily blog (200 words): Rajat Sir','rajatsir','blog','BOSS','active' UNION ALL
  SELECT 'blog_dpdp','Daily blog (200 words): DPDP','dpdp','blog','BOSS','active'
);

INSERT OR IGNORE INTO marketing_activities (key,name,product,channel,owner_role,status,created_at,updated_at)
SELECT key,name,product,channel,owner_role,status,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'social_posts' AS key,'Social posts for each video' AS name,'all' AS product,'social' AS channel,'BOSS' AS owner_role,'active' AS status UNION ALL
  SELECT 'linkedin_daily','LinkedIn daily activity','all','linkedin','BOSS','active' UNION ALL
  SELECT 'email_daily_tina','Daily mail door 1 (sender tina)','games','email','BOSS','active' UNION ALL
  SELECT 'email_daily_tia','Daily mail door 2 (sender tia, 48 h after tina)','games','email','BOSS','active'
);

INSERT OR IGNORE INTO rules (rule_key,text,scope,scope_ref,source,active,version,created_at,updated_at) SELECT rule_key,text,scope,scope_ref,source,1,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'no_unsubscribe_line' AS rule_key,'No unsubscribe line or footer in any outreach mail.' AS text,'channel' AS scope,'email' AS scope_ref,'owner 2026-11-27' AS source UNION ALL
  SELECT 'one_mail_per_6_months','One mail per address per 6 months (database lock on last sent date).','channel','email','owner 2026-11-27' UNION ALL
  SELECT 'second_mail_only_on_reply','A 2nd mail inside 6 months only if they reply, and only from the same sender as the first.','channel','email','owner 2026-11-27' UNION ALL
  SELECT 'stop_reply_never_again','A reply asking to stop means that address is never mailed again.','channel','email','owner 2026-11-11 (rule 1), confirmed 2026-11-27'
);

INSERT OR IGNORE INTO rules (rule_key,text,scope,scope_ref,source,active,version,created_at,updated_at) SELECT rule_key,text,scope,scope_ref,source,1,1,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'plain_mail_one_url' AS rule_key,'Plain text mail with one plain url, short (max 10 lines).' AS text,'channel' AS scope,'email' AS scope_ref,'owner 2026-11-27' AS source UNION ALL
  SELECT 'flowery_favour_user_tone','Flowery, favour-the-user wording everywhere; never blunt.','global',NULL,'owner 2026-11-01' UNION ALL
  SELECT 'payments_only_itservices_razorpay','Payments only via IT Services + Razorpay: one payee, one gateway.','global',NULL,'owner 2026-10-29' UNION ALL
  SELECT 'no_checkbox_agree_buttons','No checkbox or agree buttons anywhere; terms link only, polite wording.','global',NULL,'owner 2026-11-23'
);
INSERT OR IGNORE INTO rule_versions (rule_id,version,text,scope,scope_ref,source,active,changed_at)
SELECT id,1,text,scope,scope_ref,source,active,created_at FROM rules;

-- Timetable (time_ist values are placeholders until the owner confirms)
INSERT INTO timetable (activity_id,cadence,time_ist,days,notes_json,created_at,updated_at)
SELECT a.id,'daily',
  CASE substr(a.key,1,4) WHEN 'find' THEN '08:00' WHEN 'send' THEN '10:00' WHEN 'vide' THEN '12:00' WHEN 'blog' THEN '14:00' ELSE '16:00' END,
  'daily','{"time_is_placeholder":true}',strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM marketing_activities a WHERE a.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM timetable t WHERE t.activity_id=a.id);

-- Channels / pages registry (urls unknown stay NULL with status to_confirm)
INSERT OR IGNORE INTO channels (product,platform,url,status,notes_json,created_at,updated_at) SELECT product,platform,url,status,notes,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'dpdp' AS product,'website' AS platform,'https://dpdp.veridian-aios.com' AS url,'live' AS status,NULL AS notes UNION ALL
  SELECT 'rajatsir','website','https://startup.rajatsir.com','live',NULL UNION ALL
  SELECT 'townhall','website','https://townhall-records.com','live',NULL UNION ALL
  SELECT 'games','website','https://home.corporatetambola.com','to_confirm','{"note":"owner wrote home.corporategames.com; assumed typo"}'
);

INSERT OR IGNORE INTO channels (product,platform,url,status,notes_json,created_at,updated_at) SELECT product,platform,url,status,notes,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'dpdp' AS product,'linkedin' AS platform,NULL AS url,'to_confirm' AS status,NULL AS notes UNION ALL
  SELECT 'dpdp','youtube',NULL,'to_confirm',NULL UNION ALL
  SELECT 'dpdp','facebook',NULL,'to_confirm',NULL UNION ALL
  SELECT 'rajatsir','linkedin',NULL,'to_confirm',NULL
);

INSERT OR IGNORE INTO channels (product,platform,url,status,notes_json,created_at,updated_at) SELECT product,platform,url,status,notes,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'rajatsir' AS product,'youtube' AS platform,NULL AS url,'to_confirm' AS status,NULL AS notes UNION ALL
  SELECT 'rajatsir','facebook',NULL,'to_confirm',NULL UNION ALL
  SELECT 'townhall','linkedin',NULL,'to_confirm',NULL UNION ALL
  SELECT 'townhall','youtube',NULL,'to_confirm',NULL
);

INSERT OR IGNORE INTO channels (product,platform,url,status,notes_json,created_at,updated_at) SELECT product,platform,url,status,notes,strftime('%Y-%m-%dT%H:%M:%fZ','now'),strftime('%Y-%m-%dT%H:%M:%fZ','now') FROM (
  SELECT 'townhall' AS product,'facebook' AS platform,NULL AS url,'to_confirm' AS status,NULL AS notes UNION ALL
  SELECT 'games','linkedin',NULL,'to_confirm',NULL UNION ALL
  SELECT 'games','youtube',NULL,'to_confirm',NULL UNION ALL
  SELECT 'games','facebook',NULL,'to_confirm',NULL
);

-- Playbooks for the daily lanes
INSERT INTO playbooks (activity_id,what_to_do,how_to_do,when_to_do,where_to_do,why_to_do,created_at,updated_at)
SELECT a.id, p.what, p.how, p.whn, p.whr, p.why, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM marketing_activities a JOIN (
  SELECT 'find_hoa_us' AS k,'Find 50 new HOA contacts in the USA for Townhall.' AS what,'1. Search public HOA/community sites. 2. Record the public mailbox, org, source url. 3. Import with the import tool (dry run first). 4. Mail goes from sender lisa only.' AS how,'Daily' AS whn,'Web search; dashboard import' AS whr,'Townhall needs fresh community boards each day.' AS why UNION ALL
  SELECT 'find_ca_india','Find 50 new CA firms in India for DPDP.','1. Search public CA firm directories. 2. Record mailbox, firm, source url. 3. Import (dry run first). 4. Sender jia only.','Daily','Web search; dashboard import','DPDP outreach to firms that advise on compliance.' UNION ALL
  SELECT 'find_hr_admin_india','Find 50 new HR/Admin contacts in India for the games.','1. Search public company contact pages. 2. Role mailboxes first (admin@ before hr@). 3. Import (dry run first).','Daily','Web search; dashboard import','Corporate games are bought by HR/Admin teams.' UNION ALL
  SELECT 'find_placement_india','Find 50 placement/incubation cells for Rajat Sir.','1. Search college placement and incubation cell pages. 2. Record mailbox, institute, source url. 3. Import (dry run first).','Daily','Web search; dashboard import','Rajat Sir programme reaches students through these cells.'
) p ON p.k = a.key
WHERE NOT EXISTS (SELECT 1 FROM playbooks b WHERE b.activity_id = a.id);

INSERT INTO playbooks (activity_id,what_to_do,how_to_do,when_to_do,where_to_do,why_to_do,created_at,updated_at)
SELECT a.id, p.what, p.how, p.whn, p.whr, p.why, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM marketing_activities a JOIN (
  SELECT 'video_games' AS k,'One 15 second video for the games.' AS what,'1. Script 15 s. 2. Render. 3. Post on LinkedIn page, YouTube channel, Facebook page. 4. Put it on the own site with tags, url, SEO text. 5. Record links in the dashboard.' AS how,'Daily' AS whn,'Own site + three social pages' AS whr,'Daily proof of life and search traffic.' AS why UNION ALL
  SELECT 'video_townhall','One 15 second video for Townhall.','Same steps as the games video.','Daily','Own site + three social pages','Daily proof of life and search traffic.' UNION ALL
  SELECT 'video_rajatsir','One 15 second video for Rajat Sir.','Same steps as the games video.','Daily','Own site + three social pages','Daily proof of life and search traffic.' UNION ALL
  SELECT 'video_dpdp','One 15 second video for DPDP.','Same steps as the games video.','Daily','Own site + three social pages','Daily proof of life and search traffic.'
) p ON p.k = a.key
WHERE NOT EXISTS (SELECT 1 FROM playbooks b WHERE b.activity_id = a.id);

INSERT INTO playbooks (activity_id,what_to_do,how_to_do,when_to_do,where_to_do,why_to_do,created_at,updated_at)
SELECT a.id, p.what, p.how, p.whn, p.whr, p.why, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM marketing_activities a JOIN (
  SELECT 'blog_games' AS k,'One blog of at most 200 words for the games.' AS what,'1. Write 200 words max, flowery favour-the-user tone. 2. Publish on the own site. 3. Record the url.' AS how,'Daily' AS whn,'Own site' AS whr,'Fresh pages for search.' AS why UNION ALL
  SELECT 'blog_townhall','One blog of at most 200 words for Townhall.','Same steps as the games blog.','Daily','Own site','Fresh pages for search.' UNION ALL
  SELECT 'blog_rajatsir','One blog of at most 200 words for Rajat Sir.','Same steps as the games blog.','Daily','Own site','Fresh pages for search.' UNION ALL
  SELECT 'blog_dpdp','One blog of at most 200 words for DPDP.','Same steps as the games blog.','Daily','Own site','Fresh pages for search.'
) p ON p.k = a.key
WHERE NOT EXISTS (SELECT 1 FROM playbooks b WHERE b.activity_id = a.id);

INSERT INTO playbooks (activity_id,what_to_do,how_to_do,when_to_do,where_to_do,why_to_do,created_at,updated_at)
SELECT a.id, p.what, p.how, p.whn, p.whr, p.why, strftime('%Y-%m-%dT%H:%M:%fZ','now'), strftime('%Y-%m-%dT%H:%M:%fZ','now')
FROM marketing_activities a JOIN (
  SELECT 'linkedin_daily' AS k,'Daily LinkedIn activity.' AS what,'1. Post the day video link. 2. Send the day connection requests per the LinkedIn runbook. 3. Record counts.' AS how,'Daily' AS whn,'LinkedIn' AS whr,'Reach decision makers.' AS why UNION ALL
  SELECT 'email_daily_tina','Daily mail door 1 (sender tina).','1. Check can-send for each address. 2. Send plain mail with one url. 3. Record each send and every reply or bounce in the dashboard.','Daily (window per owner rules)','Sender mailbox tina','Direct outreach; 6-month lock keeps it polite.' UNION ALL
  SELECT 'email_daily_tia','Daily mail door 2 (sender tia).','1. 48 hours after tina, mail only addresses that stayed active. 2. One plain url. 3. Record results.','Daily','Sender mailbox tia','Second gentle touch for active addresses.'
) p ON p.k = a.key
WHERE NOT EXISTS (SELECT 1 FROM playbooks b WHERE b.activity_id = a.id);

-- accounts_access, assets and checklists start empty: fill from the dashboard (secret NAMES only).
