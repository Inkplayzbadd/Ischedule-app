import { useEffect } from 'react';

/**
 * Global swipe tap-guard (sw203).
 *
 * Tracks the active touch/pointer from its start point: once the
 * finger (or cursor) moves more than 8px horizontally or
 * vertically, `isSwiping()` stays true until 140ms after the touch
 * ends. Guarded press handlers consult it so a swipe that happens
 * to release over a button/card never fires the press — the
 * classic "swiped between pages and a modal popped open" bug,
 * and the same for scrolls that release over a card.
 *
 * Attached once at the app root (useSwipeGuard in App). Works via
 * window touch + pointer listeners in web/WKWebView; App also
 * drives it directly from its page-swipe PanResponders via
 * setSwipeActive, which covers native where window listeners may
 * not exist.
 */

const SWIPE_THRESHOLD_PX = 8;
const SWIPE_LINGER_MS = 140;

let startX = 0;
let startY = 0;
let tracking = false;
let swiping = false;
let releaseTimer = null;
let attached = false;

function clearReleaseTimer() {
  if (releaseTimer != null) {
    clearTimeout(releaseTimer);
    releaseTimer = null;
  }
}

function scheduleClear() {
  clearReleaseTimer();
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    swiping = false;
  }, SWIPE_LINGER_MS);
}

function onPressStart(x, y, multiTouch = false) {
  clearReleaseTimer();
  startX = x;
  startY = y;
  tracking = true;
  swiping = Boolean(multiTouch);
}

function onPressMove(x, y) {
  if (!tracking) return;
  if (Math.abs(x - startX) > SWIPE_THRESHOLD_PX || Math.abs(y - startY) > SWIPE_THRESHOLD_PX) {
    swiping = true;
  }
}

function onPressEnd() {
  tracking = false;
  scheduleClear();
}

function touchPoint(event) {
  const touch = event.changedTouches?.[0] || event.touches?.[0];
  return touch ? { x: touch.clientX, y: touch.clientY } : null;
}

/** Attach the global listeners once (web/WKWebView). Safe no-op elsewhere. */
export function attachSwipeGuard() {
  if (attached || typeof window === 'undefined' || !window.addEventListener) return;
  attached = true;
  // Touch events (the spec'd tracker; passive — observation only).
  window.addEventListener(
    'touchstart',
    (event) => {
      const point = touchPoint(event);
      if (point) onPressStart(point.x, point.y, (event.touches?.length || 0) > 1);
    },
    { passive: true },
  );
  window.addEventListener(
    'touchmove',
    (event) => {
      const point = touchPoint(event);
      if (point) onPressMove(point.x, point.y);
    },
    { passive: true },
  );
  window.addEventListener('touchend', onPressEnd, { passive: true });
  window.addEventListener('touchcancel', onPressEnd, { passive: true });
  // Pointer events mirror touch and also cover mouse drags on web.
  // Duplicate start/move reports are harmless (same coordinates).
  window.addEventListener(
    'pointerdown',
    (event) => onPressStart(event.clientX, event.clientY),
    { passive: true },
  );
  window.addEventListener(
    'pointermove',
    (event) => onPressMove(event.clientX, event.clientY),
    { passive: true },
  );
  window.addEventListener('pointerup', onPressEnd, { passive: true });
  window.addEventListener('pointercancel', onPressEnd, { passive: true });
}

/** True while a swipe/scroll gesture is in flight (or just ended). */
export function isSwiping() {
  return swiping;
}

/**
 * Drive the flag from gesture systems that already know they're
 * swiping (App's page/month PanResponders): true sets it at once,
 * false releases it with the standard 140ms linger.
 */
export function setSwipeActive(value) {
  if (value) {
    clearReleaseTimer();
    swiping = true;
  } else {
    scheduleClear();
  }
}

/** Wrap an onPress handler so it is ignored while swiping. */
export function guardPress(handler) {
  if (!handler) return handler;
  return (event) => {
    if (swiping) return undefined;
    return handler(event);
  };
}

/**
 * Wrap a useInstantPress result ({ onPressIn, onPress }) so both
 * the press-in action and the fallback press are swipe-guarded.
 */
export function guardInstantPress(press) {
  if (!press) return press;
  return {
    ...press,
    onPressIn: (event) => {
      if (swiping) return;
      press.onPressIn?.(event);
    },
    onPress: guardPress(press.onPress),
  };
}

/** App-root hook: attach the global tracker once; returns guardPress. */
export function useSwipeGuard() {
  useEffect(() => {
    attachSwipeGuard();
  }, []);
  return guardPress;
}

export default useSwipeGuard;
