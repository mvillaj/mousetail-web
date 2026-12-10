import { useLayoutEffect, type ReactNode } from 'react';
import { Link, useNavigationType } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import BrandLockup from './BrandLockup';

export const CONTACT_EMAIL = 'hello@mousetail.app';
// The AGPL obliges a network service to offer its source.
export const SOURCE_URL = 'https://github.com/mvillaj/mousetail-web';
export const LEGAL_UPDATED = 'December 8, 2026';

// Signed out, /account bounces to the landing page, so send them to sign in instead.
export function AccountLink() {
  const { user } = useAuth();
  return (
    <Link className="link" to={user ? '/account' : '/sign-in'}>
      My account
    </Link>
  );
}

export const ContactLink = () => (
  <a className="link" href={`mailto:${CONTACT_EMAIL}`}>
    {CONTACT_EMAIL}
  </a>
);

// Outside the app shell, so the pages read the same signed in, signed out or mid-onboarding.
export default function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  const navigationType = useNavigationType();
  // Outside the shell, so its scroll reset doesn't reach here. Back and forward are left to the browser.
  useLayoutEffect(() => {
    if (navigationType !== 'POP') window.scrollTo?.({ top: 0, left: 0, behavior: 'instant' });
  }, [title, navigationType]);

  return (
    <div className="legal-wrap">
      <header className="legal-head">
        <Link to="/" aria-label="Mousetail home">
          <BrandLockup />
        </Link>
      </header>
      <main className="legal">
        <h1>{title}</h1>
        <p className="small faint">Last updated {LEGAL_UPDATED}</p>
        {children}
      </main>
      <footer className="legal-foot small dim">
        <Link className="link" to="/privacy">
          Privacy
        </Link>
        <Link className="link" to="/terms">
          Terms
        </Link>
        <ContactLink />
      </footer>
    </div>
  );
}
