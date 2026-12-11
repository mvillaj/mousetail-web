-- Coffee photos keep their bytes in the photo store too (photo_blobs, see
-- 015_shot_pour.sql), so a move to object storage has one place to copy from.
-- A photo's id stays its URL and becomes its key, so no URL handed out changes.
INSERT INTO photo_blobs (id, mime, bytes)
  SELECT id, mime, bytes FROM coffee_photos;

ALTER TABLE coffee_photos DROP COLUMN mime;
ALTER TABLE coffee_photos DROP COLUMN bytes;
