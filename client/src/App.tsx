import { Navigate, Route, Routes, matchPath, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { useMachines } from './lib/machines';
import { usePageTitle } from './hooks/usePageTitle';
// The two pages a visit opens on ship in the main bundle; the rest load on first visit.
import Landing from './pages/Landing';
import Dashboard from './pages/Dashboard';
import { lazyPage } from './lib/lazyPage';
import Shell from './shell/Shell';
import PublicShell from './shell/PublicShell';
import Loading from './shell/Loading';
import { Placeholder } from './components/Skeletons';
import { PageSkeleton } from './pages/PageSkeleton';

const AuthPage = lazyPage(() => import('./pages/Auth'));
const Shots = lazyPage(() => import('./pages/Shots'));
const LogShot = lazyPage(() => import('./pages/LogShot'));
const ShotDetail = lazyPage(() => import('./pages/ShotDetail'));
const EditShot = lazyPage(() => import('./pages/EditShot'));
const Coffees = lazyPage(() => import('./pages/Coffees'));
const CoffeeDetail = lazyPage(() => import('./pages/CoffeeDetail'));
const AddCoffee = lazyPage(() => import('./pages/AddCoffee'));
const EditCoffee = lazyPage(() => import('./pages/EditCoffee'));
const Explore = lazyPage(() => import('./pages/Explore'));
const Grinders = lazyPage(() => import('./pages/Grinders'));
const Machines = lazyPage(() => import('./pages/Machines'));
const Profiles = lazyPage(() => import('./pages/Profiles'));
const ProfilePage = lazyPage(() => import('./pages/ProfilePage'));
const Fellow = lazyPage(() => import('./pages/Fellow'));
const Changelog = lazyPage(() => import('./pages/Changelog'));
const About = lazyPage(() => import('./pages/About'));
const Account = lazyPage(() => import('./pages/Account'));
const GettingStarted = lazyPage(() => import('./pages/GettingStarted'));
const Privacy = lazyPage(() => import('./pages/Privacy'));
const Terms = lazyPage(() => import('./pages/Terms'));

// The pages with a loading layout of their own. A reload onto one downloads its code alongside
// sign-in, not after it.
const PRELOADED = [
  { path: '/shots', page: Shots },
  { path: '/shots/:id', page: ShotDetail },
  { path: '/coffees', page: Coffees },
  // Ahead of the coffee's own page, whose path it matches too.
  { path: '/coffees/new', page: AddCoffee },
  { path: '/coffees/:id', page: CoffeeDetail },
];

export function preloadPageAt(pathname: string) {
  PRELOADED.find(({ path }) => matchPath(path, pathname))?.page.preload();
}

export default function App() {
  const { user, ready, signedIn } = useAuth();
  const { capabilities, ready: benchReady } = useMachines();
  const { pathname } = useLocation();
  usePageTitle(pathname, user != null);

  // Readable before sign-in, during first-run onboarding, and while auth is still loading.
  if (pathname === '/privacy') return <Privacy />;
  if (pathname === '/terms') return <Terms />;

  const pending = !ready || (user != null && !benchReady);
  if (pending && !signedIn) return <Loading />;

  if (!pending && !user) {
    return (
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/sign-in" element={<AuthPage mode="login" />} />
        <Route path="/sign-up" element={<AuthPage mode="signup" />} />
        <Route
          path="/explore"
          element={
            <PublicShell>
              <Explore />
            </PublicShell>
          }
        />
        <Route
          path="/explore/profiles/:id"
          element={
            <PublicShell>
              <ProfilePage at="explore" />
            </PublicShell>
          }
        />
        {/* An owner's link, opened signed out: it moves to the Explore address. */}
        <Route
          path="/profiles/:id"
          element={
            <PublicShell>
              <ProfilePage at="mine" />
            </PublicShell>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    );
  }

  // First run: nothing else until getting started is finished or skipped.
  if (!pending && user?.onboardedAt == null && pathname !== '/getting-started') {
    return <Navigate to="/getting-started" replace />;
  }

  // The dashboard draws its own wait, so it is the same page from the first paint to the loaded one.
  if (pending && pathname !== '/') {
    return (
      <Shell pending>
        <Placeholder label="Loading page">
          <PageSkeleton pathname={pathname} />
        </Placeholder>
      </Shell>
    );
  }

  return (
    <Shell pending={pending}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/getting-started" element={<GettingStarted />} />
        <Route path="/shots" element={<Shots />} />
        <Route path="/shots/:id" element={<ShotDetail />} />
        <Route path="/shots/:id/edit" element={<EditShot />} />
        <Route path="/log" element={<LogShot />} />
        <Route path="/coffees" element={<Coffees />} />
        <Route path="/coffees/new" element={<AddCoffee />} />
        <Route path="/coffees/:id" element={<CoffeeDetail />} />
        <Route path="/coffees/:id/edit" element={<EditCoffee />} />
        <Route path="/explore" element={<Explore />} />
        <Route path="/grinders" element={<Grinders />} />
        <Route path="/machines" element={<Machines />} />
        {capabilities.profiling !== 'none' ? (
          <>
            <Route path="/profiles" element={<Profiles />} />
            {/* The same page as a saved profile, so the first save keeps the editor on screen. */}
            <Route path="/profiles/new" element={<ProfilePage at="mine" />} />
            <Route path="/profiles/:id" element={<ProfilePage at="mine" />} />
            <Route path="/explore/profiles/:id" element={<ProfilePage at="explore" />} />
          </>
        ) : null}
        {capabilities.cloud === 'fellow' ? <Route path="/fellow" element={<Fellow />} /> : null}
        <Route path="/account" element={<Account />} />
        <Route path="/changelog" element={<Changelog />} />
        <Route path="/about" element={<About />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
