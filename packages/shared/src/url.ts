// Shared: the server decides whether to fetch, the form whether the paste is the coffee's link.
export function asUrl(input: string): string | null {
  const trimmed = input.trim();
  if (/\s/.test(trimmed)) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    new URL(trimmed);
    return trimmed;
  } catch {
    return null;
  }
}
