import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { earlierShots, intendedRecipe, suggestNextShot, type ShotLike } from '../dialin.ts';

const SOUR = -1;
const BITTER = 1;

// Fellow's Dark Roast: 18 g at 1:1.5 over one 27 s stage.
const darkRoast = {
  doseG: 18,
  profileRatio: 1.5,
  profileDurationS: 27,
  coffeeRoastLevel: 'dark',
} as const satisfies Partial<ShotLike>;

describe('a dark roast, short-ratio recipe', () => {
  test('a sour shot just short of its yield moves a small step past the recipe', () => {
    const s = suggestNextShot({ ...darkRoast, yieldG: 26.5, shotTimeS: 24, tasteBalance: SOUR });
    assert.equal(s.direction, 'more-yield');
    assert.equal(s.targetRatio, 1.6);
    assert.match(s.reason, /28\.8 g/);
    assert.match(s.reason, /profile's 1:1\.5/);
    assert.equal(s.confidence, 'medium');
  });

  test('a shot clearly short of its yield goes back to the recipe first', () => {
    const s = suggestNextShot({ ...darkRoast, yieldG: 23, shotTimeS: 25, tasteBalance: SOUR });
    assert.equal(s.targetRatio, 1.5);
    assert.match(s.reason, /That is the profile's 1:1\.5/);
  });

  test('grinds finer rather than pull far past the recipe', () => {
    const s = suggestNextShot({ ...darkRoast, yieldG: 30, shotTimeS: 27, tasteBalance: SOUR });
    assert.equal(s.direction, 'finer');
    assert.equal(s.steps, 1);
    assert.equal(s.targetRatio, undefined);
  });

  test('gives a decimal time off target to one decimal', () => {
    const on30 = { doseG: 18, yieldG: 35.5, profileRatio: 2, profileDurationS: 30 };
    assert.match(suggestNextShot({ ...on30, shotTimeS: 22.8 }).reason, /^22\.8s is 7\.2s short/);
    assert.match(suggestNextShot({ ...on30, shotTimeS: 37.1 }).reason, /^37\.1s is 7\.1s past/);
  });

  test('judges time against the profile, not a generic window', () => {
    // 22 s is inside a generic 28 s ± 5 s window but well short of a 30 s profile.
    const s = suggestNextShot({
      doseG: 18,
      yieldG: 36,
      shotTimeS: 22,
      tasteBalance: 0,
      profileRatio: 2,
      profileDurationS: 30,
    });
    assert.equal(s.direction, 'finer');
    assert.match(s.reason, /profile's 30s/);
  });
});

describe('a traditional 1:2 recipe', () => {
  const classic = { doseG: 18, profileRatio: 2, profileDurationS: 28 } as const;

  test('sour on time pulls a little longer', () => {
    const s = suggestNextShot({ ...classic, yieldG: 36, shotTimeS: 28, tasteBalance: SOUR });
    assert.equal(s.direction, 'more-yield');
    assert.equal(s.targetRatio, 2.2);
  });

  test('bitter on time stops a little sooner', () => {
    const s = suggestNextShot({ ...classic, yieldG: 36, shotTimeS: 28, tasteBalance: BITTER });
    assert.equal(s.direction, 'less-yield');
    assert.equal(s.targetRatio, 1.8);
    assert.match(s.reason, /32\.4 g/);
  });

  test('balanced on time holds with confidence', () => {
    const s = suggestNextShot({ ...classic, yieldG: 36, shotTimeS: 28, tasteBalance: 0 });
    assert.equal(s.direction, 'hold');
    assert.equal(s.confidence, 'high');
  });
});

describe('a light roast on a long ratio', () => {
  const light = {
    doseG: 18,
    profileRatio: 2.5,
    profileDurationS: 30,
    coffeeRoastLevel: 'light',
  } as const;

  test('takes a proportionally larger yield step', () => {
    const s = suggestNextShot({ ...light, yieldG: 45, shotTimeS: 31, tasteBalance: SOUR });
    assert.equal(s.direction, 'more-yield');
    assert.equal(s.targetRatio, 2.7);
    assert.match(s.reason, /48\.6 g/);
  });

  test('without a profile, a light roast expects a longer shot', () => {
    const shot = { doseG: 18, yieldG: 45, shotTimeS: 24, tasteBalance: SOUR };
    assert.equal(suggestNextShot({ ...shot, coffeeRoastLevel: 'light' }).direction, 'finer');
    assert.equal(suggestNextShot(shot).direction, 'more-yield');
  });
});

describe('a shot with no profile or recipe', () => {
  const bare = { doseG: 18, yieldG: 36, shotTimeS: 28, tasteBalance: SOUR };

  test('moves from its own ratio, not an assumed 1:2, with low confidence', () => {
    const s = suggestNextShot({ ...bare, yieldG: 27 });
    assert.equal(s.direction, 'more-yield');
    assert.equal(s.targetRatio, 1.6);
    assert.equal(s.confidence, 'low');
    assert.doesNotMatch(s.reason, /profile|usual/);
  });

  test('a borderline time call against a guessed target is less sure', () => {
    const guessed = suggestNextShot({ doseG: 18, yieldG: 36, shotTimeS: 22 });
    assert.equal(guessed.direction, 'finer');
    assert.equal(guessed.confidence, 'low');
    const known = suggestNextShot({
      doseG: 18,
      yieldG: 36,
      shotTimeS: 22,
      profileRatio: 2,
      profileDurationS: 28,
    });
    assert.equal(known.confidence, 'medium');
  });

  test('uses the recipe from well-rated earlier shots of the coffee', () => {
    const good = { doseG: 18, yieldG: 28.8, shotTimeS: 27, tasteBalance: 0, rating: 5 };
    assert.equal(intendedRecipe(bare, [good]), null);
    assert.deepEqual(intendedRecipe(bare, [good, good]), {
      ratio: 1.6,
      timeS: 27,
      source: 'history',
    });

    const s = suggestNextShot({ ...bare, yieldG: 27, shotTimeS: 27 }, [good, good]);
    assert.equal(s.targetRatio, 1.6);
    assert.match(s.reason, /your usual 1:1\.6/);
    assert.equal(s.confidence, 'medium');
  });

  test('a profile outranks history', () => {
    const good = { doseG: 18, yieldG: 45, shotTimeS: 30, rating: 5 };
    assert.equal(
      intendedRecipe({ ...darkRoast, yieldG: 27, shotTimeS: 27 }, [good, good])?.source,
      'profile',
    );
  });
});

describe('repeated sour or bitter shots', () => {
  test('still sour after pulling longer: change the grind', () => {
    const before = { ...darkRoast, yieldG: 27, shotTimeS: 27, tasteBalance: SOUR };
    const s = suggestNextShot({ ...darkRoast, yieldG: 28.8, shotTimeS: 27, tasteBalance: SOUR }, [
      before,
    ]);
    assert.equal(s.direction, 'finer');
    assert.match(s.reason, /still tasted sour/);
  });

  test('still sour after grinding finer: the yield gets more room', () => {
    const now = { ...darkRoast, yieldG: 28.8, shotTimeS: 28, tasteBalance: SOUR };
    assert.equal(suggestNextShot(now).direction, 'finer');

    const before = { ...darkRoast, yieldG: 28.8, shotTimeS: 24, tasteBalance: SOUR };
    const s = suggestNextShot(now, [before]);
    assert.equal(s.direction, 'more-yield');
    assert.equal(s.targetRatio, 1.7);
    assert.match(s.reason, /grind change did not fix it/);
  });

  test('still bitter after stopping sooner: change the grind', () => {
    const classic = { doseG: 18, profileRatio: 2, profileDurationS: 28 };
    const before = { ...classic, yieldG: 36, shotTimeS: 28, tasteBalance: BITTER };
    const s = suggestNextShot({ ...classic, yieldG: 32.4, shotTimeS: 28, tasteBalance: BITTER }, [
      before,
    ]);
    assert.equal(s.direction, 'coarser');
    assert.match(s.reason, /still tasted bitter/);
  });

  test('a switch of profile is a new recipe, not a failed adjustment', () => {
    const light = { doseG: 18, profileRatio: 2.5, profileDurationS: 30 };
    const classic = { doseG: 18, profileRatio: 2, profileDurationS: 28 };
    const before = { ...light, yieldG: 45, shotTimeS: 30, tasteBalance: BITTER };
    const s = suggestNextShot({ ...classic, yieldG: 36, shotTimeS: 28, tasteBalance: BITTER }, [
      before,
    ]);
    assert.equal(s.direction, 'less-yield');
    assert.doesNotMatch(s.reason, /still tasted/);
  });

  test('a balanced shot in between breaks the streak', () => {
    const sour = { ...darkRoast, yieldG: 27, shotTimeS: 27, tasteBalance: SOUR };
    const balanced = { ...sour, tasteBalance: 0 };
    const s = suggestNextShot({ ...darkRoast, yieldG: 28.8, shotTimeS: 27, tasteBalance: SOUR }, [
      balanced,
      sour,
    ]);
    assert.doesNotMatch(s.reason, /still tasted/);
  });
});

describe('a bitter shot near 1:1', () => {
  test('grinds coarser rather than suggest the yield it already has', () => {
    const s = suggestNextShot({ doseG: 18, yieldG: 18, shotTimeS: 28, tasteBalance: BITTER });
    assert.equal(s.direction, 'coarser');
    assert.equal(s.targetRatio, undefined);
    assert.match(s.reason, /as short as a shot goes/);
  });
});

describe('different doses on the same ratio', () => {
  for (const [doseG, grams] of [
    [16, '35.2'],
    [18, '39.6'],
    [20, '44'],
  ] as const) {
    test(`${doseG} g at 1:2 sour targets 1:2.2, ${grams} g`, () => {
      const s = suggestNextShot({
        doseG,
        yieldG: doseG * 2,
        shotTimeS: 28,
        tasteBalance: SOUR,
        profileRatio: 2,
        profileDurationS: 28,
      });
      assert.equal(s.targetRatio, 2.2);
      assert.match(s.reason, new RegExp(`${grams.replace('.', '\\.')} g`));
    });
  }
});

describe('earlierShots', () => {
  const shot = (id: string, coffeeId: string | null, brewedAt: string) => ({
    id,
    coffeeId,
    brewedAt,
  });

  test('keeps the same coffee before this shot, newest first', () => {
    const now = shot('c', 'kenya', '2026-12-03T08:00:00Z');
    const list = [
      shot('a', 'kenya', '2026-12-01T08:00:00Z'),
      now,
      shot('d', 'kenya', '2026-12-04T08:00:00Z'),
      shot('x', 'brazil', '2026-12-02T08:00:00Z'),
      shot('b', 'kenya', '2026-12-02T08:00:00Z'),
    ];
    assert.deepEqual(
      earlierShots(now, list).map((s) => s.id),
      ['b', 'a'],
    );
  });

  test('has nothing to follow for a shot with no coffee', () => {
    const now = shot('c', null, '2026-12-03T08:00:00Z');
    assert.deepEqual(earlierShots(now, [shot('a', null, '2026-12-01T08:00:00Z')]), []);
  });
});
