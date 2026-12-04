-- coffees.roast_date stays the current bag's; a null bag_opened_at means created_at.
ALTER TABLE coffees ADD COLUMN finished_at TEXT;
ALTER TABLE coffees ADD COLUMN bag_opened_at TEXT;

-- Shots carry no bag id; their bag is read off brewed_at against these dates.
CREATE TABLE coffee_bags (
  id          TEXT PRIMARY KEY,
  coffee_id   TEXT NOT NULL REFERENCES coffees(id) ON DELETE CASCADE,
  roast_date  TEXT,
  opened_at   TEXT NOT NULL,
  finished_at TEXT NOT NULL
);
CREATE INDEX coffee_bags_coffee ON coffee_bags (coffee_id, finished_at);
