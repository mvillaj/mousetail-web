import { useState, useSyncExternalStore } from 'react';
import {
  installGuide,
  installState,
  promptInstall,
  subscribeToInstall,
  type InstallGuide,
} from '../lib/install';
import { useToast } from '../components/Toast';
import { useStandalone } from './useStandalone';

export function useInstall() {
  const standalone = useStandalone();
  const { offer, installed } = useSyncExternalStore(subscribeToInstall, installState);
  const [guide] = useState(() => installGuide(navigator));
  const [shownGuide, setShownGuide] = useState<InstallGuide | null>(null);
  const toast = useToast();
  // Followed to the end, the steps are done with.
  if (installed && shownGuide) setShownGuide(null);

  return {
    canInstall: !standalone && !installed && (offer != null || guide != null),
    // The browser's own dialog where it offers one, else the steps to do it by hand.
    install: async () => {
      if (await promptInstall()) return;
      if (guide) setShownGuide(guide);
      else {
        toast({
          kind: 'error',
          title: 'Couldn’t open the install dialog',
          description: 'Look for Install in your browser’s address bar or menu.',
        });
      }
    },
    shownGuide,
    closeGuide: () => setShownGuide(null),
  };
}
