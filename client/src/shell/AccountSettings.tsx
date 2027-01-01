import { useEffect, useState } from 'react';
import { LogOut, Palette } from 'lucide-react';
import { useEntrance } from '../hooks/useEntrance';
import { useAuth } from '../lib/auth';
import { FinishPicker, ThemeToggle } from '../components/Appearance';

// Desktop puts theme and finish in a popover so the footer stays one line; the rail opens everything; the phone sheet shows it inline.
export default function AccountSettings({
  inline = false,
  rail = false,
}: {
  inline?: boolean;
  rail?: boolean;
}) {
  const { user, logout } = useAuth();
  const entrance = useEntrance(user ? 'account' : null);
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(!open);
  // The first toggle shuts it for good.
  const [openedIn, setOpenedIn] = useState(rail);
  if (openedIn !== rail) {
    setOpenedIn(rail);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    const onDown = (e: MouseEvent) => {
      if (!(e.target as Element).closest('.account')) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const controls = (
    <>
      <h3>Theme</h3>
      <ThemeToggle />
      <h3>Colour</h3>
      <FinishPicker />
    </>
  );
  const initial = user?.displayName?.trim().charAt(0).toUpperCase() || '·';

  return (
    <div className="sidebar-foot">
      {inline ? <div className="settings-inline">{controls}</div> : null}
      <div className="account">
        {inline ? null : rail ? (
          <button
            type="button"
            className="account-initial"
            onClick={toggle}
            aria-expanded={open}
            aria-haspopup="dialog"
            aria-label="Account"
            title={user?.displayName}
          >
            {initial}
          </button>
        ) : (
          <span className="account-initial" aria-hidden="true">
            {initial}
          </span>
        )}
        {/* Out of sight in the rail, so out of reach too. */}
        <div className="account-line" inert={rail}>
          <span className="account-name" data-enter={entrance}>
            {user?.displayName}
          </span>
          {inline ? null : (
            <button
              className="btn btn-ghost btn-icon"
              onClick={toggle}
              aria-expanded={open}
              aria-haspopup="dialog"
              aria-label="Theme and colour"
              title="Theme and colour"
            >
              <Palette aria-hidden="true" />
            </button>
          )}
          <button
            className="btn btn-ghost btn-icon"
            onClick={logout}
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut aria-hidden="true" />
          </button>
        </div>
        {open && !inline ? (
          <div
            className="settings-pop"
            role="dialog"
            aria-label={rail ? 'Account' : 'Theme and colour'}
          >
            {rail ? <div className="settings-name">{user?.displayName}</div> : null}
            {controls}
            {rail ? (
              <button className="btn btn-sm settings-sign-out" onClick={logout}>
                <LogOut aria-hidden="true" />
                Sign out
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
