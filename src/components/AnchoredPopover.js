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
import { BlurView } from 'expo-blur';
import Svg, { Path } from 'react-native-svg';
import { buildIosPopoverPath } from '../utils/iosPopoverPath';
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
 *
 * `solid` swaps the frosted BlurView fill for an opaque surface.
 * `arrowOffset` (px from the panel's left edge to the arrow centre)
 * shifts the panel so the arrow sits near its left edge while still
 * pointing at the trigger — used by the hamburger menu.
 *
 * `iosStyle` renders the native iOS shape instead: superellipse
 * (squircle) corners at 13pt with the arrow fused into the outline
 * (curved sides, rounded tip), a translucent dark fill over blur, a
 * faint light rim stroke, no border, and a very soft wide shadow.
 * Entry scales from 0.95 (the frosted style uses 0.92).
 */
export default function AnchoredPopover({
  open,
  anchorRect,
  onClose,
  width = 208,
  borderRadius = radius.md,
  contentStyle,
  solid = false,
  arrowOffset,
  iosStyle = false,
  children,
}) {
  const { width: windowWidth } = useWindowDimensions();
  const anim = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(false);
  const [contentHeight, setContentHeight] = useState(80);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (open) {
      mountedRef.current = true;
      setMounted(true);
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: 200,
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

  const popWidth = Math.min(width, 300, windowWidth - 16);
  const centerX = anchorRect.x + anchorRect.width / 2;
  const desiredLeft =
    arrowOffset != null ? centerX - arrowOffset : centerX - popWidth / 2;
  const left = Math.max(
    8,
    Math.min(desiredLeft, windowWidth - popWidth - 8),
  );
  const arrowX = centerX - left;
  const arrowPct = (arrowX / popWidth) * 100;
  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: iosStyle ? [0.95, 1] : [0.92, 1],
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
              width: popWidth,
              borderRadius,
              opacity: anim,
              ...(iosStyle
                ? {
                    shadowColor: '#000',
                    shadowOpacity: 0.11,
                    shadowRadius: 13.5,
                    shadowOffset: { width: 0, height: 8 },
                  }
                : null),
              transform: [{ scale }],
              transformOrigin: `${arrowPct}% 0%`,
            },
          ]}
          pointerEvents="box-none"
        >
          {iosStyle ? (
            <>
              <BlurView
                intensity={55}
                tint="dark"
                style={[styles.iosBlur, { borderRadius: 13 }]}
                pointerEvents="none"
              />
              <Svg
                width={popWidth}
                height={13 + contentHeight}
                style={styles.iosSvg}
                pointerEvents="none"
              >
                <Path
                  d={buildIosPopoverPath({
                    width: popWidth,
                    height: contentHeight,
                    arrowX,
                  })}
                  fill="rgba(40, 40, 40, 0.8)"
                  stroke="rgba(255, 255, 255, 0.22)"
                  strokeWidth={0.5}
                />
              </Svg>
            </>
          ) : solid ? (
            <View
              style={[styles.solidFill, { borderRadius }]}
              pointerEvents="none"
            />
          ) : (
            <BlurView
              intensity={55}
              tint="dark"
              style={[styles.blur, { borderRadius }]}
              pointerEvents="none"
            />
          )}
          {iosStyle ? null : (
            <View
              style={[
                styles.arrow,
                {
                  left: arrowX - 4,
                  backgroundColor: solid ? palette.surface2 : palette.materialStrong,
                },
              ]}
              pointerEvents="none"
            />
          )}
          <View
            style={[styles.content, contentStyle, iosStyle && styles.iosContentOffset]}
            onLayout={
              iosStyle
                ? (event) => {
                    const h = event.nativeEvent.layout.height;
                    if (Math.abs(h - contentHeight) > 0.5) setContentHeight(h);
                  }
                : undefined
            }
          >
            {children}
          </View>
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
    borderRadius: radius.md,
    maxWidth: 300,
    ...shadow.card,
  },
  blur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    overflow: 'hidden',
    backgroundColor: palette.materialStrong,
  },
  solidFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    overflow: 'hidden',
    backgroundColor: palette.surface2,
  },
  iosBlur: {
    position: 'absolute',
    top: 13,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  iosSvg: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  iosContentOffset: {
    marginTop: 13,
  },
  content: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  arrow: {
    position: 'absolute',
    top: -4,
    width: 8,
    height: 8,
    backgroundColor: palette.materialStrong,
    borderRadius: 2,
    transform: [{ rotate: '45deg' }],
  },
});
