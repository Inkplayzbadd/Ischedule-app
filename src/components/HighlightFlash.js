import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';

/**
 * Brief white highlight shown when a search result is tapped: the
 * target (event card, assignment row, or category box) flashes
 * white for about 1.5 seconds — held bright, then fading out — so
 * the user can find it on the page it navigated to. Purely visual
 * and touch-transparent; the parent keeps `active` true for the
 * same ~1.5s and then clears it.
 */
export default function HighlightFlash({ active, borderRadius = 10 }) {
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!active) {
      anim.setValue(0);
      return undefined;
    }
    anim.setValue(0.95);
    const animation = Animated.sequence([
      Animated.delay(450),
      Animated.timing(anim, {
        toValue: 0,
        duration: 1050,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
    ]);
    animation.start();
    return () => animation.stop();
  }, [active, anim]);

  if (!active) return null;

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.fill, { borderRadius, opacity: anim }]}
    />
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
  },
});
