import assert from 'node:assert/strict';
import test from 'node:test';
import { es1WireProfileReadSchema, es1WireProfileSchema } from '../index.ts';

// Illustrative values: these tests cover the schemas, not a real profile.
const PAYLOAD = {
  title: 'Weekend',
  notes: '',
  grindSize: 0,
  dose: 18,
  ratio: 2,
  temperature: 93,
  adaptive: false,
  decliningTemp: 'on',
  transition: 'fast',
  preInfusionEnabled: true,
  preInfusionHoldPressure: 4,
  preInfusionFillFlowRate: 2.5,
  preInfusionDuration: 8,
  infusion: [
    { duration: 10, pressure: 9 },
    { duration: 10, pressure: 6 },
  ],
  rampDownEnabled: true,
  rampDownEndPressure: 4,
  rampDownDuration: 6,
  folder: 'custom',
  settingsVersion: 1_790_000_000,
};

test('a read keeps the fields Fellow manages and the ones this package does not know', () => {
  const read = es1WireProfileReadSchema.parse({
    ...PAYLOAD,
    id: 'fp_1',
    version: 3,
    deletedAt: null,
    brandNewField: 'kept',
  });
  assert.equal(read.id, 'fp_1');
  assert.equal(read.version, 3);
  assert.equal(read.brandNewField, 'kept');
});

test('a read without an id, or with a field of the wrong type, is refused', () => {
  assert.equal(es1WireProfileReadSchema.safeParse(PAYLOAD).success, false);
  assert.equal(
    es1WireProfileReadSchema.safeParse({ ...PAYLOAD, id: 'fp_1', dose: '18' }).success,
    false,
  );
});

test('a payload parses with the read-only fields dropped, so they are never sent', () => {
  const payload = es1WireProfileSchema.parse({ ...PAYLOAD, id: 'fp_1', version: 3 });
  assert.deepEqual(payload, PAYLOAD);
});

test('a payload outside what the machine accepts is refused, naming the field', () => {
  for (const [field, value] of [
    ['preInfusionHoldPressure', 2.5],
    ['preInfusionHoldPressure', 10],
    ['preInfusionFillFlowRate', 0.5],
    ['preInfusionFillFlowRate', 7],
    ['preInfusionDuration', 0],
    ['preInfusionDuration', 121],
  ] as const) {
    const result = es1WireProfileSchema.safeParse({ ...PAYLOAD, [field]: value });
    assert.equal(result.success, false, `${field} ${value}`);
    assert.deepEqual(result.error?.issues[0]?.path, [field]);
  }
});
