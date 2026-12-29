import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { MONTHS_SHORT } from '../utils/date';
import { palette, paletteLight, useTheme } from '../theme';

/**
 * The single "Dec 2026" label. Only the current month is ever
 * shown — neighbouring months stay hidden. When the displayed
 * month changes (scroll/swipe on the label, chevrons, week paging
 * across a boundary, search jumps), the labels swish exactly like
 * the Schedule<->Tasks page switch: the outgoing month slides out
 * one way while the incoming slides in from the other over ~320ms,
 * then it locks in place on the new month until the next change.
 * onSwishStart/onSwishEnd let the parent lock its own month
 * gestures for the duration of the slide.
 */

function labelForKey(key) {
  const [year, month] = key.split('-').map(Number);
  return `${MONTHS_SHORT[(month || 1) - 1]} ${year}`;
}

function indexOfKey(key) {
  const [year, month] = key.split('-').map(Number);
  return year * 12 + (month || 1);
}

export default function MonthLabel({
  currentMonthKey,
  onSwishStart,
  onSwishEnd,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [settledKey, setSettledKey] = useState(currentMonthKey);
  const [transition, setTransition] = useState(null);
  const [viewportWidth, setViewportWidth] = useState(180);
  const progress = useRef(new Animated.Value(0)).current;
  const animRef = useRef(null);
  const safetyTimerRef = useRef(null);
  const settledRef = useRef(currentMonthKey);
  const transitionRef = useRef(null);
  const callbacksRef = useRef({ onSwishStart, onSwishEnd });
  callbacksRef.current = { onSwishStart, onSwishEnd };

  useEffect(() => () => {
    if (animRef.current) animRef.current.stop();
    if (safetyTimerRef.current) clearTimeout(safetyTimerRef.current);
  }, []);

  useEffect(() => {
    if (!transitionRef.current && currentMonthKey === settledRef.current) {
      return;
    }
    if (transitionRef.current?.toKey === currentMonthKey) return;

    // Snap any in-flight slide to its target before starting the
    // next one, so rapid month changes never stack half-slides.
    if (safetyTimerRef.current) {
      clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (animRef.current) animRef.current.stop();
    if (transitionRef.current) {
      settledRef.current = transitionRef.current.toKey;
      setSettledKey(transitionRef.current.toKey);
      transitionRef.current = null;
    }

    const fromKey = settledRef.current;
    const dir = indexOfKey(currentMonthKey) >= indexOfKey(fromKey) ? 1 : -1;
    const next = { fromKey, toKey: currentMonthKey, dir };
    transitionRef.current = next;
    setTransition(next);
    progress.setValue(0);
    callbacksRef.current.onSwishStart?.();

    const complete = () => {
      if (safetyTimerRef.current) {
        clearTimeout(safetyTimerRef.current);
        safetyTimerRef.current = null;
      }
      settledRef.current = next.toKey;
      setSettledKey(next.toKey);
      transitionRef.current = null;
      setTransition(null);
      callbacksRef.current.onSwishEnd?.();
    };

    animRef.current = Animated.timing(progress, {
      toValue: 1,
      duration: 320,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    animRef.current.start(({ finished }) => {
      if (finished) complete();
    });
    // Release the lock even if the animation is interrupted.
    safetyTimerRef.current = setTimeout(complete, 320 + 250);
  }, [currentMonthKey, progress]);

  const layer = (key, style) => (
    <Animated.View style={[styles.layer, style]}>
      <Text style={styles.label} numberOfLines={1}>
        {labelForKey(key)}
      </Text>
    </Animated.View>
  );

  return (
    <View
      style={styles.clip}
      onLayout={(event) => {
        const w = event.nativeEvent.layout.width;
        if (w > 0 && Math.abs(w - viewportWidth) > 0.5) {
          setViewportWidth(w);
        }
      }}
    >
      {transition ? (
        <>
          {layer(transition.fromKey, {
            transform: [
              {
                translateX: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -transition.dir * viewportWidth],
                }),
              },
            ],
          })}
          {layer(transition.toKey, {
            transform: [
              {
                translateX: progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [transition.dir * viewportWidth, 0],
                }),
              },
            ],
          })}
        </>
      ) : (
        layer(settledKey, null)
      )}
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  clip: {
    width: '100%',
    height: 44,
    overflow: 'hidden',
    position: 'relative',
  },
  layer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: palette.text,
    textAlign: 'center',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
