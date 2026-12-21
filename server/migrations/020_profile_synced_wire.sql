-- The machine's copy as of the last import or push. A push compares the machine against it to
-- spot an edit made in the Fellow app. NULL means no baseline, so the check is skipped.
ALTER TABLE brew_profiles ADD COLUMN synced_wire TEXT;
