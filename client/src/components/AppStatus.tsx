import { RefreshCw, WifiOff } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useBackgroundUpdate } from '../hooks/useBackgroundUpdate';
import { useOnline } from '../hooks/useOnline';
import { Banner } from './ui';

// Offline and update notices. Updates apply in the background; the banner is for when that would lose something.
export default function AppStatus() {
  const online = useOnline();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW();
  useBackgroundUpdate(needRefresh, () => updateServiceWorker(true));

  if (online && !needRefresh) return null;

  return (
    <div className="app-status" role="status">
      {!online ? (
        <Banner kind="warn" icon={WifiOff}>
          <span>You're offline. Shots and changes can't be saved until you're back.</span>
        </Banner>
      ) : null}
      {needRefresh ? (
        <Banner icon={RefreshCw}>
          <span>A new version of Mousetail is ready.</span>
          <button
            className="btn btn-sm"
            type="button"
            onClick={() => void updateServiceWorker(true)}
          >
            Reload
          </button>
        </Banner>
      ) : null}
    </div>
  );
}
