import type { MouseEvent } from 'react';
import type { MachineCapabilities } from '@brewlab/shared';
import * as NavIcons from '../components/NavIcons';

export interface NavLinkDef {
  to: string;
  label: string;
  // For the phone sheet's half-width tiles, where the full label wraps.
  shortLabel?: string;
  icon: NavIcons.NavIcon;
  end?: boolean;
  show: boolean;
}

// Opens a dialog over the current page, so it is not a link.
export interface WhatsNewEntry {
  unseen: boolean;
  open: () => void;
}

export function navFor(caps: MachineCapabilities) {
  const groups: { section: string; links: NavLinkDef[] }[] = [
    {
      section: 'Brewing',
      links: [
        { to: '/', label: 'Dashboard', icon: NavIcons.LayoutGrid, end: true, show: true },
        { to: '/shots', label: 'Shot log', icon: NavIcons.Timer, show: true },
        {
          to: '/profiles',
          label: 'Profiles',
          icon: NavIcons.Waves,
          show: caps.profiling !== 'none',
        },
      ],
    },
    {
      section: 'Equipment',
      links: [
        { to: '/machines', label: 'Machines', icon: NavIcons.Coffee, show: true },
        { to: '/grinders', label: 'Grinders', icon: NavIcons.Cog, show: true },
      ],
    },
    {
      section: 'Library',
      links: [
        { to: '/coffees', label: 'My coffees', icon: NavIcons.Bean, show: true },
        { to: '/explore', label: 'Explore', icon: NavIcons.Compass, show: true },
      ],
    },
    {
      section: 'Settings',
      links: [
        { to: '/account', label: 'My account', icon: NavIcons.UserRound, show: true },
        {
          to: '/fellow',
          label: 'Fellow integration',
          shortLabel: 'Fellow',
          icon: NavIcons.FellowMark,
          show: caps.cloud === 'fellow',
        },
      ],
    },
    {
      section: 'About',
      links: [
        {
          to: '/about',
          label: 'About Mousetail',
          shortLabel: 'About',
          icon: NavIcons.MessageCircleCode,
          show: true,
        },
        { to: '/getting-started', label: 'Getting started', icon: NavIcons.Sprout, show: true },
        { to: '/changelog', label: 'Changelog', icon: NavIcons.BookOpen, show: true },
      ],
    },
  ];
  return groups
    .map((g) => ({ ...g, links: g.links.filter((l) => l.show) }))
    .filter((g) => g.links.length > 0);
}

// Whether a click on a link changes this page, rather than opening a new tab or window.
export const opensHere = (e: MouseEvent) =>
  !e.defaultPrevented && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
