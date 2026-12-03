-- Fellow's access tokens last 15 minutes, which made the user re-enter their
-- password for nearly every push. Fellow does have a refresh call
-- (POST /v2/auth/refresh-token), so the refresh token 003 dropped comes back,
-- encrypted like the access token. NULL on rows stored before this: those
-- renew nothing and ask for the password once, as before.

ALTER TABLE fellow_connections ADD COLUMN refresh_token TEXT;
