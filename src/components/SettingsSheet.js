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
import AnchoredPopover from './AnchoredPopover';
import { GlossSheenFill } from './AccentGlossFill';

const OPTIONS = [
  { key: 'schedule', label: 'Schedule', icon: 'calendar-outline' },
  { key: 'todos', label: 'Assignments', icon: 'list-outline' },
];

const RESTORE_SOURCES = [
  { kind: 'camera', label: 'Take Photo', icon: 'camera' },
  { kind: 'library', label: 'Choose from Library', icon: 'images' },
  { kind: 'files', label: 'Choose from Files', icon: 'folder-open' },
];


/**
 * Main Settings, presented full-screen with a shared-element morph: the
 * surface grows out of the gear row that was pressed (`origin` rect in
 * window coordinates) until it covers the whole screen, and collapses
 * back into that spot on close. Dragging the header down also dismisses.
 * Lets the user choose which screen opens first: Schedule or Assignments.
 */
export default function SettingsSheet({ visible, origin, startView, onSelect, onClose, onRestoreSource, restorePopoverRequest = 0 }) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [rendered, setRendered] = useState(false);
  const [startingOpen, setStartingOpen] = useState(false);
  const [startingAnchor, setStartingAnchor] = useState(null);
  const startingTriggerRef = useRef(null);
  const [restoreAnchor, setRestoreAnchor] = useState(null);
  const [restorePopoverOpen, setRestorePopoverOpen] = useState(false);
  const restoreRowRef = useRef(null);
  const chevronAnim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(chevronAnim, {
      toValue: startingOpen ? 1 : 0,
      duration: 200,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [startingOpen, chevronAnim]);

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

  const toggleStarting = () => {
    if (startingOpen) {
      setStartingOpen(false);
      return;
    }
    const node = startingTriggerRef.current;
    if (node) {
      node.measureInWindow((px, py, w, h) => {
        setStartingAnchor({ x: px, y: py, width: w, height: h });
        setStartingOpen(true);
      });
    } else {
      setStartingOpen(true);
    }
  };

  const openRestorePopover = useCallback(() => {
    const node = restoreRowRef.current;
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        setRestoreAnchor({ x, y, width, height });
        setRestorePopoverOpen(true);
      });
    } else {
      setRestoreAnchor({
        x: spacing.xl,
        y: 200,
        width: windowWidth - spacing.xl * 2,
        height: 48,
      });
      setRestorePopoverOpen(true);
    }
  }, [windowWidth]);

  // App bumps this to reopen the popover (e.g. retry after a failed extraction).
  useEffect(() => {
    if (restorePopoverRequest > 0) openRestorePopover();
  }, [restorePopoverRequest, openRestorePopover]);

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
              useNativeDriver: true,
            }).start(() => handleClose());
          } else {
            Animated.spring(dragY, {
              toValue: 0,
              speed: 24,
              bounciness: 4,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(dragY, {
            toValue: 0,
            speed: 24,
            bounciness: 4,
            useNativeDriver: true,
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
  const currentOption = OPTIONS.find((o) => o.key === startView) || OPTIONS[0];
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
      <GlossSheenFill />
      <Animated.View
        style={[
          styles.content,
          {
            paddingTop: insets.top + spacing.lg,
            paddingBottom: insets.bottom + spacing.xl,
            opacity: progress.interpolate({
              inputRange: [0.4, 1],
              outputRange: [0, 1],
            }),
            transform: [
              {
                translateY: progress.interpolate({
                  inputRange: [0.45, 1],
                  outputRange: [12, 0],
                }),
              },
            ],
          },
        ]}
      >
        <View {...dragHandlers} style={styles.header}>
          <Text style={styles.heading}>Main Settings</Text>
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
            <Ionicons name="close" size={25} color={palette.textDim} />
          </Pressable>
        </View>

        <Text style={styles.label}>Starting screen</Text>
        <View style={styles.optionsCard}>
          <Pressable
            ref={startingTriggerRef}
            onPress={toggleStarting}
            accessibilityRole="button"
            accessibilityLabel={`Starting screen: ${currentOption.label}`}
            accessibilityState={{ expanded: startingOpen }}
            style={({ pressed }) => [
              styles.optionRow,
              pressed && styles.optionRowPressed,
            ]}
          >
            <Ionicons
              name={currentOption.icon}
              size={26}
              color={palette.text}
            />
            <Text style={[styles.optionText, styles.optionTextSelected]}>
              {currentOption.label}
            </Text>
            <Animated.View
              style={{
                transform: [
                  {
                    rotate: chevronAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: ['0deg', '180deg'],
                    }),
                  },
                ],
              }}
            >
              <Ionicons name="chevron-down" size={24} color={palette.textFaint} />
            </Animated.View>
          </Pressable>
        </View>
        <AnchoredPopover
          open={startingOpen}
          anchorRect={startingAnchor}
          onClose={() => setStartingOpen(false)}
          width={232}
          solid
        >
          {OPTIONS.map((option) => {
            const selected = startView === option.key;
            return (
              <Pressable
                key={option.key}
                onPress={() => {
                  onSelect(option.key);
                  setStartingOpen(false);
                }}
                accessibilityRole="button"
                accessibilityLabel={`Open on ${option.label}`}
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  styles.popOptionRow,
                  pressed && styles.optionRowPressed,
                ]}
              >
                <Ionicons
                  name={option.icon}
                  size={22}
                  color={selected ? palette.text : palette.textDim}
                />
                <Text
                  style={[
                    styles.optionText,
                    selected ? styles.optionTextSelected : null,
                    styles.popOptionText,
                  ]}
                >
                  {option.label}
                </Text>
                <View style={styles.checkSlot}>
                  {selected ? (
                    <Ionicons
                      name="checkmark"
                      size={22}
                      color={palette.accentText}
                    />
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </AnchoredPopover>

        <AnchoredPopover
          open={restorePopoverOpen}
          anchorRect={restoreAnchor}
          onClose={() => setRestorePopoverOpen(false)}
          width={208}
          borderRadius={10}
          contentStyle={styles.restorePopContent}
        >
          {RESTORE_SOURCES.map((source) => (
            <Pressable
              key={source.kind}
              onPress={() => {
                setRestorePopoverOpen(false);
                onRestoreSource?.(source.kind);
              }}
              accessibilityRole="button"
              accessibilityLabel={source.label}
              style={({ pressed }) => [
                styles.restorePopRow,
                pressed && styles.optionRowPressed,
              ]}
            >
              <Ionicons name={source.icon} size={20} color={palette.text} />
              <Text style={styles.restorePopLabel} numberOfLines={1}>
                {source.label}
              </Text>
            </Pressable>
          ))}
        </AnchoredPopover>

        <Text style={styles.label}>Data</Text>
        <View style={[styles.optionsCard, styles.restoreCard]}>
          <Pressable
            ref={restoreRowRef}
            onPress={openRestorePopover}
            accessibilityRole="button"
            accessibilityLabel="Restore Data"
            accessibilityState={{ expanded: restorePopoverOpen }}
            style={({ pressed }) => [
              styles.optionRow,
              pressed && styles.optionRowPressed,
            ]}
          >
            <Ionicons name="images-outline" size={26} color={palette.text} />
            <Text style={[styles.optionText, styles.optionTextSelected]}>
              Restore Data
            </Text>
            <Ionicons name="chevron-forward" size={22} color={palette.textFaint} />
          </Pressable>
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
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  closeButtonPressed: {
    backgroundColor: palette.glassStrong,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.textFaint,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  optionsCard: {
    alignSelf: 'flex-start',
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  restoreCard: {
    alignSelf: 'stretch',
  },
  restorePopContent: {
    paddingVertical: spacing.xs,
    paddingHorizontal: 0,
  },
  restorePopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 36,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: 8,
  },
  restorePopLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: palette.text,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: spacing.md,
  },
  optionRowPressed: {
    opacity: 0.75,
  },
  popOptionRow: {
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  popOptionText: {
    fontSize: 17,
    fontWeight: '500',
    lineHeight: 22,
  },
  checkSlot: {
    width: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionText: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: palette.textDim,
  },
  optionTextSelected: {
    color: palette.text,
  },
});
