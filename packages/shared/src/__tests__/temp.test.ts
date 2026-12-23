import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ES1_LIMITS } from '../es1.ts';
import { tempUnitSchema } from '../schemas.ts';
import { fToC, fitTempToLimits, formatTemp, sameTemp, shownTemp, storedTemp } from '../temp.ts';

test('a stored temperature reads in whole °F or half °C', () => {
  assert.equal(formatTemp(93, 'F'), '199 °F');
  assert.equal(formatTemp(100, 'F'), '212 °F');
  assert.equal(formatTemp(93.88, 'C'), '94 °C');
  assert.equal(formatTemp(92.6, 'C'), '92.5 °C');
});

test('every °C step from 50 to 94 survives being saved and shown again', () => {
  const { min, max } = ES1_LIMITS.tempC;
  for (let c = min; c <= max; c += 0.5) {
    assert.equal(storedTemp(c, 'C'), c);
    assert.equal(shownTemp(storedTemp(c, 'C'), 'C'), c);
  }
});

test('a temperature typed between steps is stored on the step it is shown at', () => {
  assert.equal(storedTemp(93.3, 'C'), 93.5);
  assert.equal(storedTemp(199.4, 'F'), fToC(199));
});

test('a temperature that reads as within the limits never ends up past them', () => {
  // 90.5 °C is 194.9 °F, shown as 195, which on its own is 90.56 °C.
  const limits = { min: 80.2, max: 90.5 };
  assert.equal(fitTempToLimits(fToC(195), 'F', limits), 90.5);
  assert.equal(fitTempToLimits(80, 'C', limits), 80.2);
  assert.equal(fitTempToLimits(fToC(190), 'F', limits), fToC(190));
  assert.equal(fitTempToLimits(fToC(200), 'F', limits), fToC(200), 'left to be refused');
});

test('one step in either unit is a different temperature, and rounding is not', () => {
  assert.equal(sameTemp(92.5, 93), false, 'both read 199 °F');
  assert.equal(sameTemp(fToC(199), fToC(200)), false);
  assert.equal(sameTemp(93.88, fToC(201)), true);
});

test('only °F and °C are units', () => {
  assert.equal(tempUnitSchema.safeParse({ tempUnit: 'C' }).success, true);
  assert.equal(tempUnitSchema.safeParse({ tempUnit: 'K' }).success, false);
  assert.equal(tempUnitSchema.safeParse({}).success, false);
});
