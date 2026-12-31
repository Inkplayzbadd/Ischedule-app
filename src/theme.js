/**
 * Central design tokens for the app. Everything visual flows from here so the
 * theme stays consistent across screens.
 */
import { createContext, useContext } from 'react';

export const palette = {
  // Semantic colors (iOS-style names; dark-mode values — app is dark-only).
  systemBackground: '#000000',
  secondarySystemBackground: '#1C1C1E',
  tertiarySystemBackground: '#2C2C2E',
  quaternarySystemBackground: '#3A3A3C',
  label: '#FFFFFF',
  secondaryLabel: '#E8ECF3',
  tertiaryLabel: '#C6CEDD',
  separator: 'rgba(235, 235, 245, 0.15)',

  // Legacy aliases with the same values (existing call sites).
  bg: '#000000',
  bgElevated: '#1C1C1E',
  surface: '#1C1C1E',
  surface2: '#2C2C2E',
  surface3: '#3A3A3C',
  border: '#38383A',
  borderStrong: '#48484A',
  text: '#FFFFFF',
  textDim: '#E8ECF3',
  textFaint: '#C6CEDD',

  // Dark blue accent.
  accent: '#2563EB',
  accentDeep: '#1E40AF',
  accentText: '#8AB4FF',
  onAccent: '#FFFFFF',

  glass: '#1C1C1E',
  glassStrong: '#2C2C2E',
  glassBorder: '#38383A',
  sheetGlass: '#1C1C1E',
  sheetGlassSoft: '#2C2C2E',

  // Frosted material tints, used under BlurView layers.
  material: 'rgba(28, 28, 30, 0.72)',
  materialStrong: 'rgba(44, 44, 46, 0.78)',

  danger: '#FF453A',
  dangerSoft: 'rgba(255, 69, 58, 0.16)',
  success: '#30D158',
  warning: '#FF9F0A',
};

/**
 * Light-mode counterpart of `palette` (Main Settings "Dark Mode"
 * off): same keys, iOS light values. The app's glassy surfaces keep
 * working in light mode mainly through `surface`/`text` swaps.
 */
export const paletteLight = {
  systemBackground: '#F2F2F7',
  secondarySystemBackground: '#FFFFFF',
  tertiarySystemBackground: '#F2F2F7',
  quaternarySystemBackground: '#E5E5EA',
  label: '#1C1C1E',
  secondaryLabel: '#3A3A3C',
  tertiaryLabel: '#6E6E73',
  separator: 'rgba(60, 60, 67, 0.15)',

  bg: '#F2F2F7',
  bgElevated: '#FFFFFF',
  surface: '#FFFFFF',
  surface2: '#F2F2F7',
  surface3: '#E5E5EA',
  border: '#C6C6C8',
  borderStrong: '#AEAEB2',
  text: '#1C1C1E',
  textDim: '#3A3A3C',
  textFaint: '#8E8E93',

  accent: '#2563EB',
  accentDeep: '#1E40AF',
  accentText: '#2563EB',
  onAccent: '#FFFFFF',

  glass: 'rgba(60, 60, 67, 0.10)',
  glassStrong: 'rgba(60, 60, 67, 0.18)',
  glassBorder: '#C6C6C8',
  sheetGlass: '#F2F2F7',
  sheetGlassSoft: '#FFFFFF',

  material: 'rgba(242, 242, 247, 0.82)',
  materialStrong: 'rgba(255, 255, 255, 0.88)',

  danger: '#FF3B30',
  dangerSoft: 'rgba(255, 59, 48, 0.14)',
  success: '#34C759',
  warning: '#FF9500',
};

/**
 * The active palette for the current render tree (dark `palette`
 * by default, `paletteLight` when Main Settings Dark Mode is off).
 * App provides it at the root; components read it via `useTheme()`
 * into a local `palette` shadow so every `palette.*` reference -
 * inline styles and StyleSheet factories alike - follows the
 * toggle without call-site changes.
 */
export const ThemeContext = createContext(palette);

export function useTheme() {
  return useContext(ThemeContext);
}

/**
 * Font-size multipliers for the Main Settings "Text size" choice.
 * Applied to the Tasks board's category names and assignment titles
 * (the app's main reading text).
 */
export const TEXT_SCALES = {
  small: 0.88,
  default: 1,
  large: 1.16,
  xlarge: 1.32,
};

/**
 * Glossy vertical gradient for the primary blue surfaces (selected-day
 * circle, Schedule toggle pill, blue + buttons): light top shading into
 * the accent and deep accent. Gloss comes from the gradient shading
 * only - no white highlight spot.
 */
export const accentGradient = ['#5E93FF', palette.accent, palette.accentDeep];

/**
 * Glossy vertical gradient for destructive (delete) buttons: light red
 * at the top shading into danger and a deep red, mirroring
 * accentGradient. Paired with the same sheen overlay (see
 * DangerGlossFill in AccentGlossFill.js).
 */
export const dangerGradient = ['#FF8A7A', palette.danger, '#C81E12'];

/**
 * Sheen layered over accentGradient (see AccentGlossFill): bright at
 * the top, clear through the middle, shaded at the bottom - covering
 * the whole surface rather than a single highlight spot.
 */
export const accentGlossOverlay = [
  'rgba(255, 255, 255, 0.40)',
  'rgba(255, 255, 255, 0.05)',
  'rgba(0, 0, 0, 0.18)',
];

/** Event accent colours. `key` is what gets stored in the database. */
export const EVENT_COLORS = [
  { key: 'blue', label: 'Blue', hex: '#2D7CCC' },
  { key: 'red', label: 'Red', hex: '#D15851' },
  { key: 'amber', label: 'Orange', hex: '#E2A343' },
  { key: 'green', label: 'Green', hex: '#52BB6C' },
  { key: 'teal', label: 'Cyan', hex: '#81C9E6' },
  { key: 'rose', label: 'Pink', hex: '#D04E68' },
];

export const DEFAULT_EVENT_COLOR = 'blue';
export const DEFAULT_TODO_COLOR = 'blue';

/** True for `#RRGGBB` strings — fully custom colours from the gradient picker. */
export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9A-F]{6}$/i.test(value);
}

/** A stored colour is valid if it's a preset key or a custom hex. */
export function isValidColorValue(value) {
  return isHexColor(value) || EVENT_COLORS.some((c) => c.key === value);
}

export function colorFor(key) {
  if (isHexColor(key)) {
    return { key, label: 'Custom', hex: key };
  }
  return EVENT_COLORS.find((c) => c.key === key) || EVENT_COLORS[0];
}

/** Soft, translucent version of an event colour — used for fills and chips. */
export function softHex(hex, alpha = 0.16) {
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${a}`;
}

/**
 * Shared metrics for the small anchored dropdown menus — the top-left
 * hamburger menu and every popover of the same family (per-category
 * Edit/Delete gear popovers, empty-box gear popover, Starting screen
 * selector). Single source of truth so they all render at exactly
 * the same size: 208 wide, radius 10, 36px rows, 20px icons, 15px
 * medium text.
 *
 * The Edit/Delete gear popovers deliberately break the width: at
 * 208x86 they read as a wide rectangle, so they use a shortened
 * 128px width at the same height — a squarer, snug fit for their
 * two short labels — with rounder 20px corners.
 */
export const MENU_POPOVER = {
  width: 208,
  borderRadius: 10,
  rowMinHeight: 36,
  rowBorderRadius: 8,
  iconSize: 20,
  textSize: 15,
  textWeight: '500',
  gearWidth: 128,
  gearBorderRadius: 20,
  gearRowBorderRadius: 12,
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 24,
  xxxl: 24,
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 10,
  xl: 22,
  pill: 999,
};

export const type = {
  title: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: palette.text,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: palette.text,
  },
  body: {
    fontSize: 15,
    color: palette.text,
  },
  caption: {
    fontSize: 12,
    color: palette.textDim,
  },
};

export const shadow = {
  // Subtle elevation: a 1px-offset shadow — never a big drop shadow.
  card: {
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  fab: {
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
};
