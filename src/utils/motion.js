import { Animated } from 'react-native';

/**
 * Shared expand motion: the smooth spring feel of the Schedule +
 * FAB. Pressing the FAB springs it down, overshoots slightly on
 * release, then settles — every expand/open animation in the app
 * (sheets, popovers, morphs, calendar, accordions, search, rename
 * panel) now drives off these presets so they all grow with the
 * same feel instead of each timing over its own duration/easing.
 *
 * Two flavours, chosen by what the animated value drives:
 *
 * - `EXPAND_SPRING` (the FAB's own settle spring) for normalised
 *   0->1 progress values whose outputs are small ranges (a scale
 *   of 0.92->1, a few px of rise, an opacity). Well damped
 *   (sw207): it lands with at most a whisper of overshoot past 1
 *   instead of bouncing back and forth.
 * - `EXPAND_LAYOUT_SPRING` for values that drive large geometry
 *   (a sheet rising a full window height, a full-screen morph
 *   rect, a pixel height). The same overshoot there would fling
 *   the surface well past its resting frame, so this sibling is
 *   critically damped: same stiffness family, glides in and
 *   stops dead on target like the Restore sheet already did.
 */
export const FAB_PRESS_IN_SPRING = { stiffness: 420, damping: 20, mass: 0.8 };
export const FAB_RELEASE_SPRING = { stiffness: 320, damping: 17, mass: 0.9 };
export const FAB_SETTLE_SPRING = { stiffness: 300, damping: 22, mass: 1 };

export const EXPAND_SPRING = FAB_SETTLE_SPRING;
export const EXPAND_LAYOUT_SPRING = { stiffness: 260, damping: 30, mass: 0.9 };

/**
 * sw224: the one spring for sheet slide-ups and mode-bar entrances
 * (Restore sheet travel, Settings/Minigames morph progress, the
 * Edit/Delete mode bars): a touch underdamped so the sheet lands
 * with a whisper of overshoot like native iOS sheets.
 */
export const SHEET_SLIDE_SPRING = { stiffness: 240, damping: 22, mass: 0.9 };

/**
 * Pencil-panel expand (category/item rename panels in TodoCard):
 * same family but well damped (zeta ~0.84) so the panel grows out
 * of the pencil and settles without the FAB spring's overshoot pop
 * — against the large translate-to-centre ranges, that overshoot
 * flung the panel past centre and back, which read as too springy.
 */
export const PANEL_EXPAND_SPRING = { stiffness: 280, damping: 28, mass: 1 };

/**
 * Build (but don't start) the shared expand spring for `anim`
 * towards `toValue`. Returns the animation so callers can start
 * it, chain a completion callback, or stop it in an effect
 * cleanup exactly as they did with Animated.timing/spring.
 */
export function animateExpand(anim, toValue, options = {}) {
  const { spring = EXPAND_SPRING, useNativeDriver = true } = options;
  return Animated.spring(anim, {
    toValue,
    ...spring,
    useNativeDriver,
  });
}

/**
 * The FAB release feel: spring past the resting value to
 * `overshootValue`, then settle back to `restingValue`.
 */
export function animatePressRelease(anim, restingValue = 1, overshootValue = 1.05) {
  return Animated.sequence([
    Animated.spring(anim, {
      toValue: overshootValue,
      ...FAB_RELEASE_SPRING,
      useNativeDriver: true,
    }),
    Animated.spring(anim, {
      toValue: restingValue,
      ...FAB_SETTLE_SPRING,
      useNativeDriver: true,
    }),
  ]);
}
