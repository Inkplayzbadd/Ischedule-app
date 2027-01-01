import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import AccentGlossFill from './AccentGlossFill';

const OPTIONS = [
  { value: 'schedule', label: 'Schedule', icon: 'calendar-outline' },
  { value: 'todos', label: 'Tasks', icon: 'checkmark-done-outline' },
  { value: 'timer', label: 'Timer', icon: 'timer-outline' },
];
const SEGMENT_COUNT = OPTIONS.length;

/**
 * Frosted-glass segmented slider between the Schedule, To-do and
 * Timer views. The solid dark-blue pill can be tapped, or held
 * and dragged either way; it snaps to the nearest segment on
 * release and the view follows. When the parent passes a shared
 * `pageProgress` Animated.Value plus drag callbacks (App does),
 * drags scrub the page carousel itself live (sw219) and the
 * parent's carousel writes drive this thumb - one progress,
 * both directions. The whole control is centred at
 * the top by the header layout. `reversed` (Tasks is the starting
 * screen) swaps the first two segments to match the swapped
 * carousel pages - Timer stays last on the right either way.
 */
export default function ViewToggle({
  value,
  onChange,
  reversed = false,
  pageProgress,
  onDragStart,
  onDragProgress,
  onDragRelease,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const [trackWidth, setTrackWidth] = useState(0);
  const displayedOptions = reversed ? [OPTIONS[1], OPTIONS[0], OPTIONS[2]] : OPTIONS;
  const indexOfValue = (view) => {
    const index = displayedOptions.findIndex((option) => option.value === view);
    return index >= 0 ? index : 0;
  };
  // Progress is the segment index (0, 1 or 2). When the parent
  // shares its pager progress value, use it directly so the
  // thumb and the pages are the same number written once.
  const internalProgress = useRef(
    new Animated.Value(indexOfValue(value)),
  ).current;
  const progress = pageProgress || internalProgress;
  const squash = useRef(new Animated.Value(0)).current;
  const progressValueRef = useRef(indexOfValue(value));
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
    // Smooth eased slide (no spring overshoot), plus a noticeable
    // squash-and-stretch pulse on the pill as it travels. With a
    // shared parent progress (sw219) the parent's carousel
    // settle drives this value - animating it here too would
    // fight that writer - so only the pulse runs.
    if (!pageProgress) {
      Animated.timing(progress, {
        toValue: indexOfValue(value),
        duration: 300,
        easing: Easing.inOut(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    pulseSquash();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, squash, value, reversed]);

  const segmentWidth = Math.max(0, (trackWidth - 8) / SEGMENT_COUNT);
  const compact = trackWidth > 0 && trackWidth < 260;
  const translateX = progress.interpolate({
    inputRange: Array.from({ length: SEGMENT_COUNT }, (_, i) => i),
    outputRange: Array.from({ length: SEGMENT_COUNT }, (_, i) => i * segmentWidth),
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

  // Hold-and-drag the pill: it follows the finger/cursor along the track
  // and snaps to the nearest segment (changing the view) on release.
  const sliderPanResponder = useMemo(() => {
    const settle = (_event, gestureState) => {
      const opts = reversed ? [OPTIONS[1], OPTIONS[0], OPTIONS[2]] : OPTIONS;
      if (onDragRelease) {
        // sw219: parent springs pager + thumb to the target
        // page and commits the view (velocity-aware there);
        // animating progress locally would fight its settle.
        onDragRelease(
          progressValueRef.current,
          gestureState ? gestureState.vx || 0 : 0,
        );
        pulseSquash();
        return;
      }
      const targetIndex = Math.max(
        0,
        Math.min(SEGMENT_COUNT - 1, Math.round(progressValueRef.current)),
      );
      Animated.timing(progress, {
        toValue: targetIndex,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      pulseSquash();
      onChange(opts[targetIndex].value);
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_event, gestureState) =>
        Math.abs(gestureState.dx) > 6 &&
        Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
      onPanResponderGrant: () => {
        progress.stopAnimation();
        if (onDragStart) onDragStart();
        dragStartProgressRef.current = progressValueRef.current;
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
            SEGMENT_COUNT - 1,
            dragStartProgressRef.current + gestureState.dx / segmentWidth,
          ),
        );
        progress.setValue(next);
        // sw219: scrub the carousel pages in lockstep.
        if (onDragProgress) onDragProgress(next);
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
  }, [onChange, progress, segmentWidth, reversed, onDragStart, onDragProgress, onDragRelease]);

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
            { width: segmentWidth, transform: [{ translateX }, { scaleX: pillScaleX }, { scaleY: pillScaleY }] },
          ]}
        >
          <AccentGlossFill />
        </Animated.View>
      ) : null}

      {displayedOptions.map((option) => {
        const selected = value === option.value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="tab"
            accessibilityLabel={`${option.label} view`}
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.option,
              compact ? styles.optionCompact : null,
              pressed && styles.optionPressed,
            ]}
          >
            <Text
              allowFontScaling={false}
              style={[
                styles.label,
                compact ? styles.labelCompact : null,
                selected ? styles.labelSelected : null,
              ]}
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
    flex: 2,
    maxWidth: 320,
    height: 48,
    flexDirection: 'row',
    padding: 4,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(28, 28, 30, 0.55)',
    overflow: 'hidden',
  },
  activePill: {
    position: 'absolute',
    // Blue gloss fill is the AccentGlossFill child (same full-surface
    // sheen as the selected-day circle and + buttons).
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
    gap: 8,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    zIndex: 1,
  },
  optionPressed: {
    opacity: 0.82,
  },
  optionCompact: {
    gap: 0,
    paddingHorizontal: spacing.xs / 2,
  },
  labelCompact: {
    fontSize: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.textDim,
  },
  labelSelected: {
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
