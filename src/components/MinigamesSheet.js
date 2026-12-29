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
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';

/**
 * Minigames hub, presented exactly like Main Settings: the surface
 * morphs out of the hamburger-menu row that was pressed (`origin`
 * rect in window coordinates) until it covers the whole screen,
 * and collapses back on close. Dragging the header down also
 * dismisses. Lists the available minigames the same way Main
 * Settings lists its Starting screen selector: a self-sized card
 * row, with the Restart action beside it.
 */
export default function MinigamesSheet({ visible, origin, onClose, onOpenStorageWars, onRestartStorageWars }) {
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
    animateExpand(progress, 1, {
      spring: EXPAND_LAYOUT_SPRING,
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
  const closePress = useInstantPress(handleClose);

  const handleOpenStorageWars = useCallback(() => {
    // Kick off the game (App presents it just after this sheet has
    // mostly collapsed), then morph back into the menu row.
    if (onOpenStorageWars) onOpenStorageWars();
    handleClose();
  }, [handleClose, onOpenStorageWars]);
  const storageWarsPress = useInstantPress(handleOpenStorageWars);

  // Two-tap confirm: the first tap arms Restart (label flips to
  // "Confirm?" on a red-tinted pill); a second tap within the
  // window actually resets. Letting the window lapse, or closing
  // the sheet, disarms it back to plain "Restart".
  const [restartArmed, setRestartArmed] = useState(false);
  const restartTimerRef = useRef(null);
  const clearRestartTimer = useCallback(() => {
    if (restartTimerRef.current) {
      clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
  }, []);
  useEffect(() => {
    if (!visible) {
      setRestartArmed(false);
      clearRestartTimer();
    }
  }, [visible, clearRestartTimer]);
  useEffect(() => clearRestartTimer, [clearRestartTimer]);

  const handleRestart = useCallback(() => {
    if (!restartArmed) {
      setRestartArmed(true);
      clearRestartTimer();
      restartTimerRef.current = setTimeout(() => {
        restartTimerRef.current = null;
        setRestartArmed(false);
      }, 2800);
      return;
    }
    clearRestartTimer();
    setRestartArmed(false);
    if (onRestartStorageWars) onRestartStorageWars();
  }, [onRestartStorageWars, restartArmed, clearRestartTimer]);
  const restartPress = useInstantPress(handleRestart);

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
            animateExpand(dragY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
          }
        },
        onPanResponderTerminate: () => {
          animateExpand(dragY, 0, { spring: EXPAND_LAYOUT_SPRING }).start();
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
          <Text style={styles.heading}>Minigames</Text>
          <Pressable
            {...closePress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close minigames"
            style={({ pressed }) => [
              styles.closeButton,
              pressed && styles.closeButtonPressed,
            ]}
          >
            <Ionicons name="close" size={25} color={palette.textDim} />
          </Pressable>
        </View>

        <Text style={styles.label}>Games</Text>
        <View style={styles.gamesRow}>
          <View style={styles.optionsCard}>
            <Pressable
              {...storageWarsPress}
              accessibilityRole="button"
              accessibilityLabel="Storage Wars"
              style={({ pressed }) => [
                styles.optionRow,
                pressed && styles.optionRowPressed,
              ]}
            >
              <Ionicons
                name="lock-closed-outline"
                size={26}
                color={palette.text}
              />
              <Text style={styles.optionText}>Storage Wars</Text>
              <Ionicons
                name="chevron-forward"
                size={20}
                color={palette.textFaint}
              />
            </Pressable>
          </View>
          <Pressable
            {...restartPress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={
              restartArmed ? 'Confirm restart Storage Wars' : 'Restart Storage Wars'
            }
          >
            <View
              style={[
                styles.restartWrap,
                restartArmed && styles.restartWrapArmed,
              ]}
            >
              <Ionicons
                name={restartArmed ? 'alert-circle-outline' : 'refresh-outline'}
                size={16}
                color={palette.danger}
              />
              <Text style={styles.restartText}>
                {restartArmed ? 'Confirm?' : 'Restart'}
              </Text>
            </View>
          </Pressable>
        </View>
        <Text style={styles.hint}>
          Restart clears Storage Wars cash, upgrades and the current wave. Tap
          it twice to confirm.
        </Text>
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
  // Game selector container with the Restart action beside it
  // (same arrangement as Starting screen + Apply changes).
  gamesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  optionsCard: {
    alignSelf: 'flex-start',
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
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
  optionText: {
    flex: 1,
    fontSize: 18,
    fontWeight: '600',
    color: palette.text,
  },
  restartWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  restartWrapArmed: {
    backgroundColor: palette.dangerSoft,
  },
  restartText: {
    color: palette.danger,
    fontSize: 15,
    fontWeight: '700',
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
    color: palette.textFaint,
    marginTop: 10,
    maxWidth: 300,
  },
});
