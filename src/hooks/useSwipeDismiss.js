import { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder } from 'react-native';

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
  // slight scale-up + rise + fade whenever they open.
  const enter = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!visible) return;
    panY.setValue(0);
    enter.setValue(0);
    Animated.timing(enter, {
      toValue: 1,
      duration: 240,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    }).start();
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
              useNativeDriver: false,
            }).start(() => onCloseRef.current());
          } else {
            Animated.spring(panY, {
              toValue: 0,
              speed: 24,
              bounciness: 4,
              useNativeDriver: false,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(panY, {
            toValue: 0,
            speed: 24,
            bounciness: 4,
            useNativeDriver: false,
          }).start();
        },
      }),
    [panY],
  );

  return { panY, panHandlers, enter };
}
