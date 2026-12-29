import { useEffect } from 'react';
import { WifiOff } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useBackgroundUpdate } from '../hooks/useBackgroundUpdate';
import { useOnline } from '../hooks/useOnline';
import { useUpdateChecks } from '../hooks/useUpdateChecks';
import { moveToNewBuild, noticeUpdate, payOwedReload } from '../lib/appUpdate';
import { Banner } from './ui';

// The offline notice, and the worker's updates. Those say nothing here: the menus offer one that is ready.
export default function AppStatus() {
  const online = useOnline();
  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedRefresh: () => void noticeUpdate(),
    // Its own reload skips a first visit and repeats for a page already on the new build. See below.
    onNeedReload: () => {},
  });
  useBackgroundUpdate(needRefresh, () => updateServiceWorker(true));
  useUpdateChecks();

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onControllerChange = () => void moveToNewBuild();
    const onVisibilityChange = () => payOwedReload();
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  if (online) return null;

  return (
    <div className="app-status" role="status">
      <Banner kind="warn" icon={WifiOff}>
        <span>You're offline. Shots and changes can't be saved until you're back.</span>
      </Banner>
    </div>
  );
}
