import { useCallback, useRef } from 'react';

/**
 * Instant icon-button presses: run the action on press-in (finger
 * down) instead of waiting for press-out, and swallow the trailing
 * onPress so the action only runs once. If press-in never fired
 * (e.g. assistive activation that only sends onPress), the onPress
 * runs the action as a fallback. If the press is cancelled (finger
 * slid off), the action has already run - these hooks are for
 * dedicated icon buttons, not drag/scroll surfaces (rows, cards,
 * day cells keep their release-based presses).
 */
export default function useInstantPress(action) {
  const firedRef = useRef(false);
  const actionRef = useRef(action);
  actionRef.current = action;

  const onPressIn = useCallback(() => {
    firedRef.current = true;
    actionRef.current?.();
  }, []);

  const onPress = useCallback(() => {
    if (firedRef.current) {
      firedRef.current = false;
      return;
    }
    actionRef.current?.();
  }, []);

  return { onPressIn, onPress };
}
