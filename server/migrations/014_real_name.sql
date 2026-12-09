-- The real name, kept apart from display_name.
--
-- display_name falls back to a Clerk username or the email prefix when the
-- user gave no first or last name, so shared items could show part of an
-- email as the "real name". real_name holds only first and last name, and is
-- null without them. Shared items read real_name, never display_name.
--
-- Existing rows are a guess: display_name counts as a real name unless it is
-- the current email prefix, the 'Brewer' placeholder, or has a character a
-- name rarely has but an email prefix or username often does. The last check
-- catches an older email prefix left behind after the email changed. A
-- letters-only username or old prefix may still pass as a real name until the
-- user saves their name or changes it in Clerk.
--
-- No one may opt in to showing a real name they do not have.

ALTER TABLE users ADD COLUMN real_name TEXT;

UPDATE users SET real_name = display_name
 WHERE display_name <> 'Brewer'
   AND display_name <> substr(email, 1, instr(email, '@') - 1)
   AND display_name NOT GLOB '*[0-9@._+]*';

UPDATE users SET show_real_name = 0 WHERE real_name IS NULL;
