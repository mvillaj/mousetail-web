-- What a Bluetooth scale saw while a shot poured. Apart from shots, so lists of shots stay small.
CREATE TABLE shot_curves (
  shot_id   TEXT PRIMARY KEY REFERENCES shots(id) ON DELETE CASCADE,
  -- Seconds between weights.
  step_s    REAL NOT NULL,
  -- From the start of the pour to the machine stopping, by the scale.
  pour_s    REAL NOT NULL,
  -- JSON array of grams, from the start of the pour.
  weights_g TEXT NOT NULL,
  -- JSON copy of the profile's stages and transition when the shot was logged, as the profile may
  -- change later. Null without a profile.
  plan      TEXT
);
