import { useState } from 'react';

// How a part of a page arrives, for its `data-enter`. `content` names what it shows, or null while it
// waits. Content the page waited for is revealed, and content that replaces other content updates in
// place. What was there from the start stays still, so coming back to a page replays nothing.
// `surface` is whether what it sits on is on screen yet: what comes in with its surface has no
// entrance of its own.
export function useEntrance(
  content: string | null,
  surface = true,
): 'reveal' | 'update' | undefined {
  const [first, setFirst] = useState(surface ? content : undefined);
  if (first === undefined && surface) setFirst(content);
  if (first === undefined || content === null || content === first) return undefined;
  return first === null ? 'reveal' : 'update';
}
