import { useEffect, useState } from 'react';

// The link tapped in a menu, until its page arrives.
export function useGoing() {
  const [going, setGoing] = useState<string | null>(null);
  // Back during a slow load returns to the page still on screen, so no new page comes to clear it.
  useEffect(() => {
    if (going == null) return;
    const cancel = () => setGoing(null);
    window.addEventListener('popstate', cancel);
    return () => window.removeEventListener('popstate', cancel);
  }, [going]);
  return [going, setGoing] as const;
}
