-- The Kingrinder K6 used the maker's burr travel per click as particle size, so its settings
-- converted too fine. As in 006: only calibrations still on the old built-in values move, and shots
-- keep the microns they were logged with.
UPDATE grinders
SET calibration = '{"umPerUnit":8.7,"interceptUm":9,"source":"community"}'
WHERE built_in_id = 'kingrinder-k6'
  AND json_extract(calibration, '$.umPerUnit') = 16
  AND json_extract(calibration, '$.interceptUm') = 0
  AND json_extract(calibration, '$.source') = 'measured';

-- The old note was ours, so it goes even where the owner recalibrated: it states the wrong figure.
UPDATE grinders
SET notes = '60 clicks per rotation, external adjustment. Kingrinder publishes 16 µm of burr travel per click. Espresso range from the Honest Coffee Guide chart.'
WHERE built_in_id = 'kingrinder-k6'
  AND notes = '16 µm per click, external adjustment.';
