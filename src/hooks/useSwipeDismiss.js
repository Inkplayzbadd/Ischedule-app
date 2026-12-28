import { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder } from 'react-native';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';

/**
 * Swipe-down-to-dismiss for bottom sheets. Attach `panHandlers` to the
 * sheet's grab handle and `panY` to an Animated.View wrapping the sheet:
 * dragging down follows the finger, releasing past the threshold (or
 * with a downward flick) slides the sheet away and closes it, otherwise
 * it springs back into place.
 */
export default function useSwipeDismiss(onClose, visible) {
  const panY = useRef(new Animated.Value(0)).current;
  // Shared-element style entrance: sheets grow out of their button with a
  // slight scale-up + rise + fade whenever they open, on the shared
  // FAB expand spring (see src/utils/motion.js).
  const enter = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!visible) return;
    panY.setValue(0);
    enter.setValue(0);
    animateExpand(enter, 1).start();
  }, [visible, panY, enter]);

  const panHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          panY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 90 || gesture.vy > 0.5) {
            Animated.timing(panY, {
              toValue: 600,
              duration: 160,
              easing: (t) => t * t,
              useNativeDriver: true,
            }).start(() => onCloseRef.current());
          } else {
            animateExpand(panY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(panY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
        },
      }),
    [panY],
  );

  return { panY, panHandlers, enter };
}
