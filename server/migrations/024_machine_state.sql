-- How a sent profile's copy looked the last time Fellow listed its machine, and when that was.
-- NULL until then, or when the copy can't be compared. sync_state stays about edits made here.
ALTER TABLE brew_profiles ADD COLUMN machine_state TEXT CHECK (machine_state IN ('in_sync', 'changed', 'gone'));
ALTER TABLE brew_profiles ADD COLUMN machine_checked_at TEXT;
