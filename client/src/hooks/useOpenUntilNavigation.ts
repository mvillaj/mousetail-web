import { useState } from 'react';
import { useLocation } from 'react-router-dom';

// An open menu closes in the commit that brings the new page, so it uncovers that page and never the one being left.
export function useOpenUntilNavigation() {
  const { key } = useLocation();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(key);
  if (at !== key) {
    setAt(key);
    setOpen(false);
  }
  return [open, setOpen] as const;
}
