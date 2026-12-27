import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing } from '../theme';

const OPTIONS = [
  { key: 'schedule', label: 'Schedule', icon: 'calendar-outline' },
  { key: 'todos', label: 'Assignments', icon: 'list-outline' },
];

/**
 * Main settings, presented full-screen with a shared-element morph: the
 * surface grows out of the gear row that was pressed (`origin` rect in
 * window coordinates) until it covers the whole screen, and collapses
 * back into that spot on close. Dragging the header down also dismisses.
 * Lets the user choose which screen opens first: Schedule or Assignments.
 */
export default function SettingsSheet({ visible, origin, startView, onSelect, onClose }) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!visible) return;
    closingRef.current = false;
    setRendered(true);
    progress.setValue(0);
    dragY.setValue(0);
    Animated.timing(progress, {
      toValue: 1,
      duration: 340,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start();
  }, [visible, progress]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragY.setValue(0);
    Animated.timing(progress, {
      toValue: 0,
      duration: 260,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        setRendered(false);
        onCloseRef.current();
      }
    });
  }, [progress]);

  const dragHandlers = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderMove: (_event, gesture) => {
          dragY.setValue(Math.max(0, gesture.dy));
        },
        onPanResponderRelease: (_event, gesture) => {
          if (gesture.dy > 90 || gesture.vy > 0.5) {
            Animated.timing(dragY, {
              toValue: windowHeight,
              duration: 160,
              easing: (t) => t * t,
              useNativeDriver: false,
            }).start(() => handleClose());
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              speed: 24,
              bounciness: 4,
              useNativeDriver: false,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            speed: 24,
            bounciness: 4,
            useNativeDriver: false,
          }).start();
        },
      }),
    [dragY, handleClose, windowHeight],
  );

  if (!rendered) return null;

  const source = origin || {
    x: windowWidth / 2,
    y: windowHeight / 2,
    width: 0,
    height: 0,
  };
  const morph = (from, to) =>
    progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });

  return (
    <Animated.View
      style={[
        styles.morph,
        {
          left: morph(source.x, 0),
          top: morph(source.y, 0),
          width: morph(source.width, windowWidth),
          height: morph(source.height, windowHeight),
          borderRadius: morph(10, 0),
          backgroundColor: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [palette.surface2, palette.bg],
          }),
          transform: [{ translateY: dragY }],
        },
      ]}
    >
      <Animated.View
        style={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
            opacity: progress.interpolate({
              inputRange: [0.25, 1],
              outputRange: [0, 1],
            }),
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0.35, 1],
                  outputRange: [12, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View {...dragHandlers} style={styles.header}>
          <Text style={styles.heading}>Settings</Text>
          <Pressable
            onPress={handleClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close settings"
            style={({ pressed }) => [
              styles.closeButton,
              pressed && styles.closeButtonPressed,
            ]}
          >
            <Ionicons name="close" size={20} color={palette.textDim} />
          </Pressable>
        </View>

        <Text style={styles.subheading}>Choose what opens first.</Text>

        <Text style={styles.label}>First screen</Text>
        <View style={styles.optionsCard}>
          {OPTIONS.map((option) => {
            const selected = startView === option.key;
            return (
              <Pressable
                key={option.key}
                onPress={() => onSelect(option.key)}
                accessibilityRole="button"
                accessibilityLabel={`Open on ${option.label}`}
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  pressed && styles.optionRowPressed,
                ]}
              >
                <Ionicons
                  name={option.icon}
                  size={20}
                  color={selected ? palette.text : palette.textDim}
                />
                <Text
                  style={[
                    styles.optionText,
                    selected ? styles.optionTextSelected : null,
                  ]}
                >
                  {option.label}
                </Text>
                <View style={styles.optionCheck}>
                  {selected ? (
                    <Ionicons name="checkmark" size={19} color={palette.accentText} />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  morph: {
    position: 'absolute',
    overflow: 'hidden',
    zIndex: 50,
    elevation: 50,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
    color: palette.text,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  closeButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  subheading: {
    fontSize: 13,
    color: palette.textDim,
    marginTop: 2,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.textFaint,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  optionsCard: {
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: spacing.md,
  },
  optionRowPressed: {
    opacity: 0.75,
  },
  optionText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: palette.textDim,
  },
  optionTextSelected: {
    color: palette.text,
  },
  optionCheck: {
    width: 22,
    alignItems: 'flex-end',
  },
});
