import { useEffect, useMemo, useRef } from 'react';
import { Animated, PanResponder } from 'react-native';

/**
 * Swipe-down-to-dismiss for bottom sheets. Attach `panHandlers` to the
 * sheet's grab handle and `panY` to an Animated.View wrapping the sheet:
 * dragging down follows the finger, releasing past the threshold (or
 * with a downward flick) slides the sheet away and closes it, otherwise
 * it springs back into place.
 */
export default function useSwipeDismiss(onClose, visible) {
  const panY = useRef(new Animated.Value(0)).current;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (visible) panY.setValue(0);
  }, [visible, panY]);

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

  return { panY, panHandlers };
}
