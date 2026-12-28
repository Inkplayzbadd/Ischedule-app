import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { palette, radius, shadow, spacing } from '../theme';

/**
 * Small popover anchored to a tapped element: a rounded panel with an
 * arrow on its top edge pointing at the trigger, scaling + fading in
 * from the anchor point (transformOrigin at the arrow tip). A
 * transparent backdrop fills the screen behind the panel — tapping
 * anywhere outside dismisses it via `onClose`.
 *
 * `anchorRect` is the trigger's window rect ({ x, y, width, height }
 * from measure()); the panel is centered under the trigger, clamped
 * to the screen edges. `open` drives visibility — the exit animation
 * runs before the modal unmounts.
 */
export default function AnchoredPopover({
  open,
  anchorRect,
  onClose,
  width = 208,
  children,
}) {
  const { width: windowWidth } = useWindowDimensions();
  const anim = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (open) {
      mountedRef.current = true;
      setMounted(true);
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 180,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else if (mountedRef.current) {
      Animated.timing(anim, {
        toValue: 0,
        duration: 150,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          mountedRef.current = false;
          setMounted(false);
        }
      });
    }
  }, [open, anim]);

  if (!mounted || !anchorRect) return null;

  const centerX = anchorRect.x + anchorRect.width / 2;
  const left = Math.max(
    8,
    Math.min(centerX - width / 2, windowWidth - width - 8),
  );
  const arrowX = centerX - left;
  const arrowPct = (arrowX / width) * 100;
  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1],
  });

  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close popover"
        />
        <Animated.View
          style={[
            styles.popover,
            {
              left,
              top: anchorRect.y + anchorRect.height + 8,
              width,
              opacity: anim,
              transform: [{ scale }],
              transformOrigin: `${arrowPct}% 0%`,
            },
          ]}
          pointerEvents="box-none"
        >
          <View style={[styles.arrow, { left: arrowX - 7 }]} />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  popover: {
    position: 'absolute',
    backgroundColor: palette.surface2,
    borderRadius: radius.lg,
    padding: spacing.xs,
    ...shadow.card,
  },
  arrow: {
    position: 'absolute',
    top: -7,
    width: 14,
    height: 14,
    backgroundColor: palette.surface2,
    borderRadius: 2,
    transform: [{ rotate: '45deg' }],
  },
});
