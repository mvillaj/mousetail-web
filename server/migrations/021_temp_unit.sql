-- How temperatures are shown to this user. Storage stays Celsius.
ALTER TABLE users ADD COLUMN temp_unit TEXT NOT NULL DEFAULT 'F' CHECK (temp_unit IN ('F', 'C'));
