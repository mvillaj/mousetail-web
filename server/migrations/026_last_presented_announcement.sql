-- The newest What's new announcement a toast has told this user about. Null: none yet.
-- last_seen_announcement is the newest one they have opened.
ALTER TABLE users ADD COLUMN last_presented_announcement TEXT;
