// The Themis Mini and Ultra share these: https://github.com/BooKooCode/OpenSource
export const SCALE_SERVICE = 0x0ffe;
export const WEIGHT_CHARACTERISTIC = 0xff11;
export const COMMAND_CHARACTERISTIC = 0xff12;

// Zeroes the scale. The last byte is the XOR of the rest.
export const TARE = Uint8Array.of(0x03, 0x0a, 0x01, 0x00, 0x00, 0x08);

const READING_LENGTH = 20;
const MINUS = '-'.charCodeAt(0);

// The weight in grams, or null for a damaged message or one that isn't a reading.
export function readWeight(message: DataView): number | null {
  if (message.byteLength !== READING_LENGTH) return null;
  // The last byte is the XOR of the rest, so a sound message comes to zero.
  let check = 0;
  for (let i = 0; i < READING_LENGTH; i++) check ^= message.getUint8(i);
  if (check !== 0 || message.getUint8(0) !== 0x03 || message.getUint8(1) !== 0x0b) return null;

  const hundredths = (message.getUint8(7) << 16) | message.getUint16(8);
  // The scale weighs in tenths but can send 33.59 for 33.6.
  const grams = Math.round(hundredths / 10) / 10;
  return message.getUint8(6) === MINUS ? -grams : grams;
}
