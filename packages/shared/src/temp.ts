// The ES1 is Fahrenheit-native. Storage stays Celsius; anything shown to a person, the model included, converts at the edge.
export const cToF = (c: number) => (c * 9) / 5 + 32;
export const fToC = (f: number) => ((f - 32) * 5) / 9;

// Whole degrees F, the way the machine displays them.
export const roundF = (c: number) => Math.round(cToF(c));
