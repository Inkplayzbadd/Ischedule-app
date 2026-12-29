import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

/**
 * A checkmark inside a ring, animated ring -> checkmark.
 *
 * mode="filled": the ring is a checkbox — it fills with `fillColor`
 * and the check pops in as `filled` flips (the todo row's tick box,
 * 100ms). Mounting with filled=true starts filled, so already-done
 * rows don't animate on entry.
 *
 * mode="play": a one-shot flourish for the checkmark in a bottom
 * sheet's primary button — when `play` turns true the ring scales
 * in around the check, then fades away leaving just the checkmark,
 * so the button ends up looking like it did before.
 */
export default function RingCheckmark({
  size = 26,
  checkSize,
  ringColor = '#FFFFFF',
  fillColor = null,
  checkColor = '#FFFFFF',
  mode = 'filled',
  filled = false,
  play = false,
  duration = 100,
  style,
}) {
  const progress = useRef(
    new Animated.Value(mode === 'filled' && filled ? 1 : 0),
  ).current;

  useEffect(() => {
    if (mode === 'play') {
      if (play) {
        progress.setValue(0);
        Animated.timing(progress, {
          toValue: 1,
          duration,
          useNativeDriver: false,
        }).start();
      } else {
        progress.setValue(0);
      }
      return;
    }
    Animated.timing(progress, {
      toValue: filled ? 1 : 0,
      duration,
      useNativeDriver: false,
    }).start();
  }, [mode, filled, play, duration, progress]);

  const isPlay = mode === 'play';
  const ringOpacity = isPlay
    ? progress.interpolate({ inputRange: [0, 0.65, 1], outputRange: [1, 1, 0] })
    : 1;
  const ringScale = isPlay
    ? progress.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] })
    : progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] });
  const checkOpacity = isPlay
    ? progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0, 1] })
    : progress;
  const checkScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.4, 1],
  });
  const backgroundColor = fillColor
    ? progress.interpolate({
        inputRange: [0, 1],
        outputRange: ['rgba(0, 0, 0, 0)', fillColor],
      })
    : 'transparent';

  return (
    <Animated.View
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: ringColor,
          backgroundColor,
          opacity: ringOpacity,
          transform: [{ scale: ringScale }],
        },
        // Last so caller opacity (pending rows) wins over the ring's.
        style,
      ]}
    >
      <Animated.View
        style={{ opacity: checkOpacity, transform: [{ scale: checkScale }] }}
      >
        <Ionicons
          name="checkmark"
          size={checkSize || Math.round(size * 0.62)}
          color={checkColor}
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ring: {
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
});
