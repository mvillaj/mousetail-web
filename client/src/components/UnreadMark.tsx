import type { ReactNode } from 'react';

// Puts a dot on an icon's corner. The row's own dot, in the phone menu, marks the current page instead.
export default function UnreadMark({ unread, children }: { unread: boolean; children: ReactNode }) {
  return (
    <span className="unread-mark">
      {children}
      {unread ? (
        <>
          <span className="unread-dot" aria-hidden="true" />
          <span className="sr-only">Unread: </span>
        </>
      ) : null}
    </span>
  );
}
