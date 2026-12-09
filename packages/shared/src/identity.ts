export interface PublicIdentity {
  // From first and last name only. Null when the user gave neither.
  realName: string | null;
  username: string | null;
  showRealName: boolean;
}

export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `${Array.from(word)[0].toLocaleUpperCase()}.`)
    .join('');
}

// Shown when there is no username and no real name to take initials from.
export const ANONYMOUS_BREWER = 'A Mousetail brewer';

// The name others see on shared coffees and profiles. The real name MUST only appear when opted in.
// Nothing here MAY come from the email address.
export function publicName({ realName, username, showRealName }: PublicIdentity): string {
  if (showRealName && realName) return realName;
  if (username) return username;
  return realName ? initials(realName) : ANONYMOUS_BREWER;
}

// Names that would read as the app speaking, as on changelog entries.
const RESERVED_USERNAMES = new Set(['mousetail', 'admin', 'administrator']);

// Initials are what people without a username show as, so a username like "A.L." could pass for someone else.
const LOOKS_LIKE_INITIALS = /^[A-Za-z](\.[A-Za-z])+\.?$/;

// Null when the username can be saved. Shared so the account form and the server agree.
export function usernameProblem(username: string): string | null {
  if (!/^[A-Za-z0-9_.]{3,30}$/.test(username)) {
    return 'Use 3 to 30 letters, numbers, underscores or periods';
  }
  if (!/[A-Za-z0-9]/.test(username)) return 'Include at least one letter or number';
  if (LOOKS_LIKE_INITIALS.test(username)) return "A username can't look like initials";
  if (RESERVED_USERNAMES.has(username.toLowerCase())) return 'That username is reserved';
  return null;
}
