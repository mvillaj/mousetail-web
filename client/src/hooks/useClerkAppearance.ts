import { useEffect, useState } from 'react';
import { useTheme } from '../lib/theme';

// Reads resolved CSS custom properties so the stylesheet stays the source of truth; Clerk can't do colour maths on `var()`.
function buildAppearance() {
  const style = getComputedStyle(document.documentElement);
  const v = (name: string) => style.getPropertyValue(name).trim();

  return {
    variables: {
      colorPrimary: v('--crema'),
      colorPrimaryForeground: v('--on-accent'),
      colorBackground: v('--surface'),
      colorForeground: v('--text'),
      colorMuted: v('--bg-raised'),
      colorMutedForeground: v('--text-dim'),
      colorInput: v('--bg-raised'),
      colorInputBackground: v('--bg-raised'),
      colorInputForeground: v('--text'),
      colorBorder: v('--border-strong'),
      colorRing: v('--crema-dim'),
      colorDanger: v('--bad'),
      colorSuccess: v('--good'),
      colorWarning: v('--warn'),
      colorModalBackdrop: v('--scrim'),
      // Legacy aliases this Clerk version still reads.
      colorText: v('--text'),
      colorTextOnPrimaryBackground: v('--on-accent'),
      colorTextSecondary: v('--text-dim'),
      borderRadius: v('--radius'),
      fontFamily: v('--sans'),
    },
    elements: {
      // Match .card so the box sits in the page.
      cardBox: {
        border: `1px solid ${v('--border')}`,
        boxShadow: v('--shadow'),
        background: v('--surface'),
      },
      // Flatten Clerk's inner card so the box reads as one surface.
      card: { boxShadow: 'none' },
      // Clerk styles social buttons for a light card; set label and icon explicitly. Matches .btn.
      socialButtonsBlockButton: {
        backgroundColor: v('--surface-2'),
        borderColor: v('--border-strong'),
        color: v('--text'),
      },
      socialButtonsBlockButtonText: {
        color: v('--text'),
        fontWeight: '500',
      },
      // The default "Last used" badge vanishes into the card. Match .tag.accent.
      lastAuthenticationStrategyBadge: {
        background: v('--action-soft'),
        border: `1px solid ${v('--action-line')}`,
        color: v('--text'),
        fontWeight: '600',
      },
      // The default 7%-alpha rules around "or" all but disappear on --surface.
      dividerLine: { background: v('--border-strong') },
      // Clerk's footer background shows as a seam; a hairline separates "Secured by" instead.
      footer: { background: 'transparent', borderTop: `1px solid ${v('--border')}` },
      // Its sign-up link leaves the app for Clerk's hosted page; the segmented control already switches modes.
      footerAction: { display: 'none' },
      headerTitle: { fontFamily: v('--display') },
    },
  };
}

// Rebuilds when the resolved theme or finish changes, including on the OS changing under "auto".
export function useClerkAppearance() {
  const { resolved, finish } = useTheme();
  const [appearance, setAppearance] = useState(buildAppearance);

  useEffect(() => {
    setAppearance(buildAppearance());
  }, [resolved, finish]);

  return appearance;
}
