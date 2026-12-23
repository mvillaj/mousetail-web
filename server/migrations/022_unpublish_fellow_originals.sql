-- Fellow's own profiles and Drops are not the user's to publish; only a copy is.
UPDATE brew_profiles SET is_public = 0 WHERE origin IN ('factory', 'drop') AND is_public = 1;
