-- Sealed bags kept beside the open one, on the shelf or in the freezer. Opening one makes it the
-- coffee's current bag: its roast date moves onto the coffee and its stints become the current bag's.
CREATE TABLE coffee_spare_bags (
  id         TEXT PRIMARY KEY,
  coffee_id  TEXT NOT NULL REFERENCES coffees(id) ON DELETE CASCADE,
  roast_date TEXT,
  added_at   TEXT NOT NULL
);
CREATE INDEX coffee_spare_bags_coffee ON coffee_spare_bags (coffee_id, added_at);

-- A stint belongs to the current bag (both null), a past bag (bag_id) or a spare (spare_id).
ALTER TABLE coffee_freezer_stints
  ADD COLUMN spare_id TEXT REFERENCES coffee_spare_bags(id) ON DELETE CASCADE
  CHECK (spare_id IS NULL OR bag_id IS NULL);

DROP INDEX coffee_freezer_one_open;
CREATE UNIQUE INDEX coffee_freezer_one_open
  ON coffee_freezer_stints (coffee_id) WHERE bag_id IS NULL AND spare_id IS NULL AND thawed_on IS NULL;
-- Each spare is in the freezer at most once at a time.
CREATE UNIQUE INDEX coffee_freezer_one_open_spare
  ON coffee_freezer_stints (spare_id) WHERE spare_id IS NOT NULL AND thawed_on IS NULL;
