-- How a user appears on what they share.
--
-- Shared coffees and profiles used to show display_name, the real name from
-- Clerk. Now they show the username if one is set, initials if not, and the
-- real name only when show_real_name is on. Everyone starts with it off.
--
-- Usernames are unique ignoring case, so no one can take "Ada" beside "ada".

ALTER TABLE users ADD COLUMN username TEXT;
ALTER TABLE users ADD COLUMN show_real_name INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX users_username_nocase ON users (username COLLATE NOCASE);
