import { Link, useNavigate } from 'react-router-dom';
import { SignIn, SignUp } from '@clerk/clerk-react';
import BrandLockup from '../components/BrandLockup';
import { useClerkAppearance } from '../hooks/useClerkAppearance';

// Clerk's form inside our hero; separate URLs so the landing can link to each mode.
export default function AuthPage({ mode }: { mode: 'login' | 'signup' }) {
  const navigate = useNavigate();
  const setMode = (m: 'login' | 'signup') =>
    navigate(m === 'login' ? '/sign-in' : '/sign-up', { replace: true });
  const appearance = useClerkAppearance();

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

        <div className="segmented w-full mb-4">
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

        <div className="center">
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
