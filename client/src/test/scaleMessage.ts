// A Bookoo weight message, as the scale sends it.
export function scaleMessage(grams: number): DataView {
  const bytes = new Uint8Array(20);
  const hundredths = Math.round(Math.abs(grams) * 100);
  bytes.set([0x03, 0x0b]);
  bytes[5] = 1;
  bytes[6] = (grams < 0 ? '-' : '+').charCodeAt(0);
  bytes.set([hundredths >> 16, (hundredths >> 8) & 0xff, hundredths & 0xff], 7);
  bytes[19] = bytes.reduce((a, b) => a ^ b, 0);
  return new DataView(bytes.buffer);
}
