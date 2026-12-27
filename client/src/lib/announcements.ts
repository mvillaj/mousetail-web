import { Coffee, Cog, Download, type LucideIcon } from 'lucide-react';
import type { PublicUser } from '@brewlab/shared';
import bagPhotoDark from '../assets/whats-new/bag-photo-dark.webp';
import bagPhotoLight from '../assets/whats-new/bag-photo-light.webp';

interface Feature {
  title: string;
  description: string;
  // `to` MUST be a page every account can open, whatever machine it has.
  action?: { label: string; to: string };
}

export interface Announcement {
  // `<publishedOn>-<slug>`, so ids sort by age. Unrelated to the app's version. MUST NOT change once released.
  id: string;
  // YYYY-MM-DD, never a day ahead: anyone who joined before it is shown it, so a later date would announce to new accounts.
  publishedOn: string;
  // Told in a toast: what they can now do, not that there was an update.
  // `short` is for a phone, under "New in Mousetail": a line or two at most.
  toast: { title: string; description: string; short: string };
  featured?: Feature & {
    // One per theme, the same size.
    image?: { light: string; dark: string; alt: string; width: number; height: number };
  };
  improvements: (Feature & { icon: LucideIcon })[];
}

// Newest first; only the first is ever shown. For what changes what people can do: the rest goes in the changelog.
export const ANNOUNCEMENTS: Announcement[] = [
  {
    id: '2026-12-27-bag-photo',
    publishedOn: '2026-12-27',
    toast: {
      title: 'Something new is brewing.',
      description: 'You can now add coffees by scanning the bag.',
      short: 'Coffee bag scanning and more.',
    },
    featured: {
      title: 'Add coffee by scanning the bag',
      description:
        'Scan your coffee bag and let Mousetail fill in the details for you. Review what it finds, then save the coffee along with its photo.',
      image: {
        light: bagPhotoLight,
        dark: bagPhotoDark,
        alt: 'A photo of a coffee bag beside the name and roaster read from its label.',
        width: 1472,
        height: 380,
      },
      action: { label: 'Add a coffee', to: '/coffees/new' },
    },
    improvements: [
      {
        icon: Coffee,
        title: 'Make a profile active on your ES1',
        description: 'Choose what the machine brews next, without opening the Fellow app.',
      },
      {
        icon: Cog,
        title: 'Edit a custom grinder',
        description: 'Correct its scale or calibration after you’ve saved it.',
        action: { label: 'Open grinders', to: '/grinders' },
      },
      {
        icon: Download,
        title: 'Install Mousetail',
        description: 'Open it from your home screen or desktop. Look under About in the menu.',
      },
    ],
  },
];

// Not opened yet, so the navigation keeps its dot.
export function isUnseen(
  { id, publishedOn }: Announcement,
  user: Pick<PublicUser, 'onboardedAt' | 'lastSeenAnnouncement'>,
): boolean {
  // To someone who joined since, it isn't new.
  if (user.onboardedAt == null || user.onboardedAt.slice(0, 10) >= publishedOn) return false;
  return user.lastSeenAnnouncement == null || user.lastSeenAnnouncement < id;
}

// Not told about it yet, so a toast may.
export function isUnannounced(
  announcement: Announcement,
  user: Pick<PublicUser, 'onboardedAt' | 'lastSeenAnnouncement' | 'lastPresentedAnnouncement'>,
): boolean {
  const { lastPresentedAnnouncement: told } = user;
  return isUnseen(announcement, user) && (told == null || told < announcement.id);
}
