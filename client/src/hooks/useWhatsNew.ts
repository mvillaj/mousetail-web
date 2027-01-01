import { useEffect, useEffectEvent, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useDismissToast, useToast } from '../components/Toast';
import { ANNOUNCEMENTS, isUnannounced, isUnseen, type Announcement } from '../lib/announcements';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { hasUnsavedWork } from '../lib/unsaved';
import { useOpenUntilNavigation } from './useOpenUntilNavigation';

// A toast tells them once, on arriving at the dashboard; only they open the dialog, and opening it is what counts as seen.
// A link inside the dialog closes it as the new page arrives.
export function useWhatsNew() {
  const { user, setUser } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useOpenUntilNavigation();
  const toast = useToast();
  const dismissToast = useDismissToast();
  const toastId = useRef<number | null>(null);
  const latest: Announcement | undefined = ANNOUNCEMENTS[0];
  const unseen = latest != null && user != null && isUnseen(latest, user);

  function record(what: 'seen' | 'presented', { id }: Announcement) {
    const field = what === 'seen' ? 'lastSeenAnnouncement' : 'lastPresentedAnnouncement';
    setUser((current) => current && { ...current, [field]: id });
    api(`/auth/me/announcement-${what}`, { method: 'POST', body: { id } }).catch(() => {
      // Nothing for them to do about it: the account is unchanged, so the next visit offers it again.
    });
  }

  function putToastAway() {
    if (toastId.current != null) dismissToast(toastId.current);
    toastId.current = null;
  }

  function show() {
    putToastAway();
    if (latest && unseen) record('seen', latest);
    setOpen(true);
  }

  const cameFrom = useRef<string | null>(null);
  // Its own save counts as unsaved work, and StrictMode runs the effect again while that is out.
  const announced = useRef(false);
  const arrive = useEffectEvent((from: string | null) => {
    if (pathname !== '/' || !latest || !user || !isUnannounced(latest, user)) return;
    // Straight from logging a shot they are still dialling in, so it waits for the next visit.
    if (from === '/log' || (hasUnsavedWork() && !announced.current)) return;
    announced.current = true;
    record('presented', latest);
    toastId.current = toast({
      kind: 'announcement',
      title: latest.toast.title,
      description: latest.toast.description,
      compact: { title: 'New in Mousetail', description: latest.toast.short },
      action: { label: 'See what’s new', onSelect: show },
    });
  });
  const leave = useEffectEvent(putToastAway);
  // The shell is up before the account is known, and there is nobody to tell until it is.
  const known = user != null;
  useEffect(() => {
    if (!known) return;
    arrive(cameFrom.current);
    cameFrom.current = pathname;
    // It belongs to the dashboard, so it doesn't follow them into a form.
    return () => leave();
  }, [pathname, known]);

  return { latest, unseen, open, show, close: () => setOpen(false) };
}
