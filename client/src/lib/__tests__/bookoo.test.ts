import { describe, expect, it } from 'vitest';
import { scaleMessage } from '../../test/scaleMessage';
import { readWeight, TARE } from '../bookoo';

const bytes = (hex: string) =>
  new DataView(Uint8Array.from(hex.split(' '), (b) => parseInt(b, 16)).buffer);

it('zeroes the scale with the bytes Bookoo publishes', () => {
  expect([...TARE]).toEqual([0x03, 0x0a, 0x01, 0x00, 0x00, 0x08]);
  // The last byte checks the rest.
  expect(TARE.reduce((a, b) => a ^ b, 0)).toBe(0);
});

describe('readWeight', () => {
  it('reads a message recorded from a Themis Ultra, to the tenth it weighs in', () => {
    // The scale's own figure here is 33.59.
    const recorded = '03 0b 00 4a 38 01 2b 00 0d 1f 2b 01 18 50 00 96 01 00 00 b7';
    expect(readWeight(bytes(recorded))).toBe(33.6);
  });

  it('reads below zero, and past what two bytes hold', () => {
    expect(readWeight(scaleMessage(-81.4))).toBe(-81.4);
    expect(readWeight(scaleMessage(1000))).toBe(1000);
  });

  it('ignores a damaged message, a short one and other kinds', () => {
    const damaged = scaleMessage(36);
    damaged.setUint8(9, damaged.getUint8(9) ^ 1);
    expect(readWeight(damaged)).toBeNull();
    expect(readWeight(bytes('03 0b 08'))).toBeNull();
    const firmware = scaleMessage(0);
    firmware.setUint8(1, 0x0c);
    firmware.setUint8(19, firmware.getUint8(19) ^ 0x0b ^ 0x0c);
    expect(readWeight(firmware)).toBeNull();
  });
});
