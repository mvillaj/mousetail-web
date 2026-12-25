import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { SignIn, SignUp } from '@clerk/clerk-react';
import BrandLockup from '../components/BrandLockup';
import { useClerkAppearance } from '../hooks/useClerkAppearance';
import { holdUnsaved } from '../lib/unsaved';

// If Clerk never renders the next form, let the box go rather than hold an empty space.
const HOLD_LIMIT_MS = 1000;

// Clerk's form inside our hero; separate URLs so the landing can link to each mode.
export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const navigate = useNavigate();
  const setMode = (m: 'login' | 'signup') =>
    navigate(m === 'login' ? '/sign-in' : '/sign-up', { replace: true });
  const appearance = useClerkAppearance();
  // Clerk's step lives in memory, so a reload while the person fetches an emailed code would start over.
  useEffect(() => holdUnsaved(), []);

  // Clerk empties the box a frame before it renders the other form. Hold the last height across that gap, or the centred card jumps.
  const formBox = useRef<HTMLDivElement>(null);
  const lastHeight = useRef(0);
  useEffect(() => {
    const box = formBox.current;
    if (!box) return;
    const observer = new ResizeObserver(() => {
      if (box.offsetHeight > 0) lastHeight.current = box.offsetHeight;
    });
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  // Keyed on mode, not the toggle, so Clerk's own links between the forms are held too. Layout effect so the hold lands before paint.
  useLayoutEffect(() => {
    const box = formBox.current;
    if (!box || lastHeight.current === 0) return;
    const rendered = () => (box.firstElementChild?.clientHeight ?? 0) > 0;
    if (rendered()) return;
    box.style.minHeight = `${lastHeight.current}px`;
    const observer = new MutationObserver(() => {
      if (rendered()) release();
    });
    const timeout = window.setTimeout(() => release(), HOLD_LIMIT_MS);
    function release() {
      observer.disconnect();
      window.clearTimeout(timeout);
      box?.style.removeProperty('min-height');
    }
    observer.observe(box, { childList: true, subtree: true });
    return release;
  }, [mode]);

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-hero">
          <Link to="/" aria-label="Mousetail home">
            <BrandLockup heading pour />
          </Link>
          <p className="dim small mt-2">
            Track every shot you pull — across machines, grinders, coffees and profiles.
          </p>
        </div>

        <div className="segmented w-full mb-4" role="group" aria-label="Account">
          <button
            className={mode === 'login' ? 'on grow' : 'grow'}
            onClick={() => setMode('login')}
          >
            Sign in
          </button>
          <button
            className={mode === 'signup' ? 'on grow' : 'grow'}
            onClick={() => setMode('signup')}
          >
            Create account
          </button>
        </div>

        <div className="center" ref={formBox}>
          {mode === 'login' ? (
            <SignIn routing="virtual" appearance={appearance} />
          ) : (
            <SignUp routing="virtual" appearance={appearance} />
          )}
        </div>

        <p className="auth-legal small faint">
          By continuing, you agree to the{' '}
          <Link className="link" to="/terms">
            terms of service
          </Link>{' '}
          and{' '}
          <Link className="link" to="/privacy">
            privacy policy
          </Link>
          .
        </p>
      </div>
    </div>
  );
}
