import { StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import type { ReactNode } from 'react';
import { BrowserRouter, useNavigate } from 'react-router-dom';
import { ClerkProvider } from '@clerk/clerk-react';
import { LazyMotion, MotionConfig } from 'motion/react';
// Its history listener must be on the window before the router adds its own.
import './hooks/useLeaveGuard';
import App, { preloadPageAt } from './App';
import Loading from './shell/Loading';
import AppStatus from './components/AppStatus';
import PageErrorBoundary from './components/PageErrorBoundary';
import { AuthProvider, wasSignedInHere } from './lib/auth';
import { MachineProvider } from './lib/machines';
import { loadMotionFeatures } from './lib/motion';
import { ThemeProvider, applyTheme, storedPref } from './lib/theme';
import { AiProvider } from './lib/ai';
import { ToastProvider } from './components/Toast';
import { releaseLaunchScreen } from './shell/launchScreen';
import './styles/fonts.css';
import './styles/app.scss';

// Before render: child effects run before the parent's, and this avoids a wrong-theme flash.
applyTheme(storedPref());
releaseLaunchScreen(document.getElementById('launch'));

const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

// Otherwise ClerkProvider throws deep in its tree, leaving a blank page.
if (!publishableKey) {
  document.getElementById('root')!.innerHTML =
    '<div style="font:14px system-ui;padding:40px;max-width:60ch;margin:0 auto">' +
    '<h1 style="font-size:18px">Missing VITE_CLERK_PUBLISHABLE_KEY</h1>' +
    '<p>Add it to the <code>.env</code> at the repo root, then restart <code>pnpm dev</code>. ' +
    'See <code>.env.example</code>.</p></div>';
  throw new Error('VITE_CLERK_PUBLISHABLE_KEY is not set — see .env.example');
}

// Otherwise Clerk sets `window.location`, reloading the page on sign-out.
function ClerkWithRouter({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  return (
    // vite.config.ts preloads clerk-js from the key and version; a script option added here MUST be added there.
    <ClerkProvider
      publishableKey={publishableKey}
      clerkJSVersion={__CLERK_JS_VERSION__ || undefined}
      afterSignOutUrl="/"
      routerPush={(to) => navigate(to)}
      routerReplace={(to) => navigate(to, { replace: true })}
    >
      {children}
    </ClerkProvider>
  );
}

// A signed-out visitor is sent to the landing page, so their page's code would go unused.
if (wasSignedInHere()) preloadPageAt(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* reducedMotion="user" honours the OS; strict makes importing full `motion` throw, protecting the lazy load. */}
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadMotionFeatures} strict>
        <BrowserRouter>
          <ClerkWithRouter>
            <ThemeProvider>
              <AuthProvider>
                <MachineProvider>
                  <AiProvider>
                    <ToastProvider>
                      {/* For pages outside the shell: sign-in, privacy and terms. */}
                      <PageErrorBoundary standalone>
                        <Suspense fallback={<Loading shell={false} />}>
                          <App />
                        </Suspense>
                      </PageErrorBoundary>
                      <AppStatus />
                    </ToastProvider>
                  </AiProvider>
                </MachineProvider>
              </AuthProvider>
            </ThemeProvider>
          </ClerkWithRouter>
        </BrowserRouter>
      </LazyMotion>
    </MotionConfig>
  </StrictMode>,
);
