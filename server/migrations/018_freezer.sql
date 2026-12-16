-- Time a bag spent in the freezer, one row per stint. Dates are local calendar days, like roast_date.
-- A null bag_id is the coffee's current bag; starting a new bag files its stints under the bag it archives.
CREATE TABLE coffee_freezer_stints (
  id        TEXT PRIMARY KEY,
  coffee_id TEXT NOT NULL REFERENCES coffees(id) ON DELETE CASCADE,
  bag_id    TEXT REFERENCES coffee_bags(id) ON DELETE CASCADE,
  frozen_on TEXT NOT NULL,
  thawed_on TEXT,
  CHECK (thawed_on IS NULL OR thawed_on >= frozen_on)
);
CREATE INDEX coffee_freezer_stints_bag ON coffee_freezer_stints (coffee_id, bag_id);
-- The current bag is in the freezer at most once at a time.
CREATE UNIQUE INDEX coffee_freezer_one_open
  ON coffee_freezer_stints (coffee_id) WHERE bag_id IS NULL AND thawed_on IS NULL;
