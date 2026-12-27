/**
 * Central design tokens for the app. Everything visual flows from here so the
 * dark theme stays consistent across screens.
 */

export const palette = {
  bg: '#000000',
  bgElevated: '#1C1C1E',
  surface: '#1C1C1E',
  surface2: '#2C2C2E',
  surface3: '#3A3A3C',
  border: '#38383A',
  borderStrong: '#48484A',

  // Secondary text is intentionally close to white rather than grey.
  text: '#FFFFFF',
  textDim: '#E8ECF3',
  textFaint: '#C6CEDD',

  accent: '#2563EB',
  accentDeep: '#1E40AF',
  accentText: '#8AB4FF',
  onAccent: '#FFFFFF',

  glass: '#1C1C1E',
  glassStrong: '#2C2C2E',
  glassBorder: '#38383A',
  sheetGlass: '#1C1C1E',
  sheetGlassSoft: '#2C2C2E',

  danger: '#FF453A',
  dangerSoft: 'rgba(255, 69, 58, 0.16)',
  success: '#30D158',
  warning: '#FF9F0A',
};

/** Event accent colours. `key` is what gets stored in the database. */
export const EVENT_COLORS = [
  { key: 'blue', label: 'Blue', hex: '#0A84FF' },
  { key: 'red', label: 'Red', hex: '#FF453A' },
  { key: 'amber', label: 'Orange', hex: '#FF9F0A' },
  { key: 'green', label: 'Green', hex: '#30D158' },
  { key: 'teal', label: 'Cyan', hex: '#64D2FF' },
  { key: 'rose', label: 'Pink', hex: '#FF375F' },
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

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 40,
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
  // Native iOS grouped surfaces are flat: no drop shadows.
  card: {
    shadowColor: '#000',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
  fab: {
    shadowColor: '#000',
    shadowOpacity: 0,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 0 },
    elevation: 0,
  },
};
