import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet } from 'react-native';
import { palette, paletteLight, useTheme } from '../theme';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';

/**
 * Clean iOS pill switch (sw209): flat 51x31 track (accent when
 * on, quiet grey when off) with a white knob sliding on the
 * shared layout spring. Presses stop propagation so a switch
 * nested inside a tappable row (e.g. the Schedule alarm row in
 * EventEditor) doesn't also fire the row's own toggle.
 */
export default function IosSwitch({ on, onPress, accessibilityLabel }) {
  const palette = useTheme();
  const isLight = palette === paletteLight;
  const anim = useRef(new Animated.Value(on ? 1 : 0)).current;

  useEffect(() => {
    animateExpand(anim, on ? 1 : 0, {
      spring: EXPAND_LAYOUT_SPRING,
      useNativeDriver: false,
    }).start();
  }, [on, anim]);

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [2, 22],
  });
  const backgroundColor = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [isLight ? '#E5E5EA' : 'rgba(255, 255, 255, 0.16)', palette.accent],
  });

  return (
    <Pressable
      onPress={(event) => {
        event?.stopPropagation?.();
        onPress?.();
      }}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      style={styles.track}
    >
      <Animated.View style={[styles.trackFill, { backgroundColor }]} />
      <Animated.View
        style={[styles.knob, { transform: [{ translateX }] }]}
        pointerEvents="none"
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: {
    width: 51,
    height: 31,
    borderRadius: 16,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  trackFill: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 16,
    backgroundColor: palette.tertiarySystemBackground,
  },
  knob: {
    position: 'absolute',
    left: 0,
    top: 2,
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    shadowColor: '#000000',
    shadowOpacity: 0.18,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
});
