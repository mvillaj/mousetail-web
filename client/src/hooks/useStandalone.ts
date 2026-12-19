import { useState } from 'react';

// Opened from the home screen rather than a browser tab. Fixed for a launch, so read once.
// iOS before 16.4 only reports it on `navigator.standalone`.
export function isStandalone(): boolean {
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  return 'standalone' in navigator && navigator.standalone === true;
}

export function useStandalone(): boolean {
  const [standalone] = useState(isStandalone);
  return standalone;
}
