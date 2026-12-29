import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import AccentGlossFill from './AccentGlossFill';

/**
 * Mini segmented slider for the editor's quick-time presets — the same
 * treatment as the main Schedule/Assignments toggle: frosted-glass
 * track, glossy blue pill that slides to the selected segment and
 * squashes when grabbed, held, dragged, or changed. Tap a segment, or
 * hold-drag the pill either way and it snaps to the nearest on release.
 *
 * Props: options [{ label, ... }], activeIndex (-1 when no preset
 * matches — the pill still stays visible, parked at its last spot),
 * onSelect(option).
 */
export default function QuickTimeToggle({ options, activeIndex, onSelect }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const count = options.length;
  const [trackWidth, setTrackWidth] = useState(0);
  const progress = useRef(new Animated.Value(activeIndex >= 0 ? activeIndex : 0)).current;
  const squash = useRef(new Animated.Value(0)).current;
  const pillOpacity = useRef(new Animated.Value(1)).current;
  const progressValueRef = useRef(activeIndex >= 0 ? activeIndex : 0);
  const dragStartProgressRef = useRef(0);
  const squashHeldRef = useRef(false);

  // Squash-and-stretch pulse: flatten (wide/short), overshoot the other
  // way (narrow/tall), then settle back to rest.
  const pulseSquash = () => {
    squash.stopAnimation();
    squashHeldRef.current = false;
    Animated.sequence([
      Animated.timing(squash, {
        toValue: 1,
        duration: 110,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(squash, {
        toValue: -0.5,
        duration: 130,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(squash, {
        toValue: 0,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  };

  useEffect(() => {
    const listenerId = progress.addListener(({ value: nextValue }) => {
      progressValueRef.current = nextValue;
    });
    return () => progress.removeListener(listenerId);
  }, [progress]);

  useEffect(() => {
    if (activeIndex < 0) {
      // Custom times picked elsewhere: the pill stays visible,
      // parked where it was (the editor normally passes the nearest
      // preset instead of -1, so this is just a safety net).
      Animated.timing(pillOpacity, {
        toValue: 1,
        duration: 150,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(pillOpacity, {
      toValue: 1,
      duration: 150,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    Animated.timing(progress, {
      toValue: activeIndex,
      duration: 300,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start();
    pulseSquash();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, squash, pillOpacity, activeIndex]);

  const segmentWidth = Math.max(0, (trackWidth - 8) / count);
  const translateX = progress.interpolate({
    inputRange: [0, Math.max(1, count - 1)],
    outputRange: [0, segmentWidth * (count - 1)],
  });
  // squash = 1 -> flattened (wide/short); squash = -1 -> stretched
  // (narrow/tall); 0 is rest.
  const pillScaleX = squash.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [0.94, 1, 1.12],
  });
  const pillScaleY = squash.interpolate({
    inputRange: [-1, 0, 1],
    outputRange: [1.06, 1, 0.87],
  });

  // Hold-and-drag the pill: it follows the finger/cursor along the
  // track and snaps to the nearest segment (applying that preset)
  // on release.
  const sliderPanResponder = useMemo(() => {
    const settle = () => {
      const target = Math.max(
        0,
        Math.min(count - 1, Math.round(progressValueRef.current)),
      );
      Animated.timing(progress, {
        toValue: target,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      pulseSquash();
      onSelect(options[target]);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        Math.abs(gestureState.dx) > 6 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
      onPanResponderGrant: () => {
        progress.stopAnimation();
        dragStartProgressRef.current = progressValueRef.current;
        pillOpacity.setValue(1);
        // Grabbing the pill squashes it flat, fast.
        squash.stopAnimation();
        squashHeldRef.current = true;
        Animated.timing(squash, {
          toValue: 1,
          duration: 110,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }).start();
      },
      onPanResponderMove: (_event, gestureState) => {
        if (segmentWidth <= 0) return;
        const next = Math.max(
          0,
          Math.min(
            count - 1,
            dragStartProgressRef.current + gestureState.dx / segmentWidth,
          ),
        );
        progress.setValue(next);
        // Keep the pill squashed while held; it flattens a touch more
        // the further you drag it from where you grabbed it.
        if (squashHeldRef.current) {
          squash.stopAnimation();
          squashHeldRef.current = false;
        }
        const travel = Math.min(1, Math.abs(gestureState.dx) / segmentWidth);
        squash.setValue(0.7 + travel * 0.3);
      },
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onSelect, options, progress, segmentWidth, count]);

  return (
    <View
      {...sliderPanResponder.panHandlers}
      style={styles.wrap}
      accessibilityRole="tablist"
      onLayout={(event) => setTrackWidth(event.nativeEvent.layout.width)}
    >
      <BlurView intensity={44} tint="dark" style={StyleSheet.absoluteFill} />

      {segmentWidth > 0 ? (
        <Animated.View
          style={[
            styles.activePill,
            {
              width: segmentWidth,
              opacity: pillOpacity,
              transform: [{ translateX }, { scaleX: pillScaleX }, { scaleY: pillScaleY }],
            },
          ]}
        >
          <AccentGlossFill />
        </Animated.View>
      ) : null}

      {options.map((option, index) => {
        const selected = activeIndex === index;
        return (
          <Pressable
            key={option.label}
            onPress={() => onSelect(option)}
            accessibilityRole="tab"
            accessibilityLabel={`${option.label} preset`}
            accessibilityState={{ selected }}
            style={({ pressed }) => [styles.option, pressed && styles.optionPressed]}
          >
            <Text
              style={[styles.label, selected ? styles.labelSelected : null]}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}


function createStyles(palette) {
  return StyleSheet.create({
  wrap: {
    height: 46,
    flexDirection: 'row',
    padding: 4,
    marginTop: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(28, 28, 30, 0.55)',
    overflow: 'hidden',
  },
  activePill: {
    position: 'absolute',
    // Glossy blue fill is the AccentGlossFill child (like the + FAB).
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  option: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    zIndex: 1,
  },
  optionPressed: {
    opacity: 0.82,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    color: palette.text,
  },
  labelSelected: {
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
