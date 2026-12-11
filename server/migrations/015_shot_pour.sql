-- The pour that followed a shot: which milk drink it went into, the latte art
-- pattern, and a photo of the cup. All optional, set apart from the shot's
-- recipe (PUT /shots/:id/pour), so editing the shot never clears them.
ALTER TABLE shots ADD COLUMN milk_drink TEXT;
ALTER TABLE shots ADD COLUMN latte_art TEXT;

-- One photo per shot. This row is what the app queries; the image itself is
-- an object in photo_blobs, reached only through lib/photo-store.ts.
CREATE TABLE shot_photos (
  id         TEXT PRIMARY KEY,
  shot_id    TEXT NOT NULL UNIQUE REFERENCES shots(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);

-- Shaped like a bucket: a key, a content type and the bytes, and no foreign
-- key, because a bucket can't cascade. Code that removes a photo deletes its
-- object explicitly. Moving to object storage (Tigris, R2 or S3) means:
--   1. photo-store.ts writes, reads and deletes in the bucket instead;
--      GET /api/photos/:id redirects there, so every URL handed out still works.
--   2. A one-off script copies each row here to the bucket under its id.
--   3. A later migration drops this table.
-- Kept in the database for now for the reason in 010_coffee_photos.sql:
-- Litestream backs up this file and nothing else.
CREATE TABLE photo_blobs (
  id    TEXT PRIMARY KEY,
  mime  TEXT NOT NULL,
  bytes BLOB NOT NULL
);
