-- A photo of the bag, one per coffee. Kept in the database rather than on the
-- volume beside it: Litestream replicates this file and nothing else, so a
-- photo stored anywhere else would have no backup.
--
-- The id is random and is the photo's URL, so an <img> can load it without a
-- session token. A new photo gets a new id, which lets the URL be cached forever.
--
-- This is deliberate for now, not forever. Photos are ~100-300 KB after the
-- client shrinks them, so the database grows by roughly 1 GB per 5,000. Past
-- about 1 GB, mostly photos, or once a Litestream restore takes more than a
-- minute or two, move them to object storage (Tigris, R2 or S3):
--   1. Add a storage_key column; the PUT route writes to the bucket instead.
--   2. GET /api/photos/:id redirects to the bucket or CDN, so every URL
--      already handed out keeps working.
--   3. A one-off script copies each row's bytes to the bucket under its id,
--      sets storage_key, then drops the bytes.
-- Clients only ever use the photoUrl the API returns, so none of this touches
-- the client.
CREATE TABLE coffee_photos (
  id         TEXT PRIMARY KEY,
  coffee_id  TEXT NOT NULL UNIQUE REFERENCES coffees(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL,
  bytes      BLOB NOT NULL,
  created_at TEXT NOT NULL
);
