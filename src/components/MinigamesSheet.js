import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import SheetHeader from './SheetHeader';

const COIN_ICON = require('../../assets/coin.png');
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { EXPAND_LAYOUT_SPRING, SHEET_SLIDE_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';

/**
 * Minigames hub, presented exactly like Main Settings: the surface
 * morphs out of the hamburger-menu row that was pressed (`origin`
 * rect in window coordinates) until it covers the whole screen,
 * and collapses back on close. Dragging the header down also
 * dismisses. Lists the available minigames the same way Main
 * Settings lists its Starting screen selector: a self-sized card
 * row.
 */
export default function MinigamesSheet({ visible, origin, onClose, onOpenStorageWars }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const progress = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  const closingRef = useRef(false);
  const closeSafetyRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [rendered, setRendered] = useState(false);

  useEffect(() => {
    if (!visible) return;
    closingRef.current = false;
    if (closeSafetyRef.current) {
      clearTimeout(closeSafetyRef.current);
      closeSafetyRef.current = null;
    }
    setRendered(true);
    progress.setValue(0);
    dragY.setValue(0);
    // sw224: same shared sheet spring as Settings (see there).
    let settled = false;
    animateExpand(progress, 1, {
      spring: SHEET_SLIDE_SPRING,
      useNativeDriver: false,
    }).start(() => {
      settled = true;
    });
    // Safety: if the spring's completion is ever lost on iOS, the
    // morph would strand invisible at progress 0. Force the
    // resting frame instead of staying dead (never while closing).
    const safety = setTimeout(() => {
      if (!settled && !closingRef.current) progress.setValue(1);
    }, 1400);
    return () => clearTimeout(safety);
  }, [visible, progress]);

  const handleClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragY.setValue(0);
    let settled = false;
    const finishClose = () => {
      if (settled) return;
      settled = true;
      setRendered(false);
      onCloseRef.current();
    };
    // sw224: reverse on the same sheet spring (was a 260ms timing),
    // unmounting only when it settles.
    animateExpand(progress, 0, {
      spring: SHEET_SLIDE_SPRING,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) finishClose();
    });
    // Safety: never leave an invisible-but-mounted Modal
    // swallowing touches if the completion callback is lost.
    // Cleared on the next open.
    closeSafetyRef.current = setTimeout(finishClose, 1100);
  }, [progress]);

  const handleOpenStorageWars = useCallback(() => {
    // Kick off the game (App presents it just after this sheet has
    // mostly collapsed), then morph back into the menu row.
    if (onOpenStorageWars) onOpenStorageWars();
    handleClose();
  }, [handleClose, onOpenStorageWars]);
  const storageWarsPress = useInstantPress(handleOpenStorageWars);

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
    <Modal
      transparent
      animationType="none"
      presentationStyle="overFullScreen"
      visible={rendered}
      onRequestClose={handleClose}
    >
    <Animated.View
      pointerEvents="box-none"
      style={[styles.dragShell, { transform: [{ translateY: dragY }] }]}
    >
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
          // sw227: fade the shrinking morph box fully transparent
          // before it reaches its tiny origin square on close, so
          // no split-second grey box flashes at the end.
          opacity: progress.interpolate({
            inputRange: [0, 0.22, 1],
            outputRange: [0, 1, 1],
          }),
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
        {/* sw231: same header as Settings — centered title, blue
            Done on the right, no left button / X. */}
        <View {...dragHandlers}>
          <SheetHeader title="Minigames" doneLabel="Done" onDone={handleClose} />
        </View>

        <Text style={styles.label}>Games</Text>
        <View style={styles.gamesGrid}>
          <Pressable
            {...storageWarsPress}
            accessibilityRole="button"
            accessibilityLabel="Storage Wars"
            style={({ pressed }) => [
              styles.gameTile,
              pressed && styles.gameTilePressed,
            ]}
          >
            <LinearGradient
              colors={['#2B2416', '#16181D']}
              style={styles.gameTileGradient}
            >
              <Image
                source={COIN_ICON}
                style={styles.gameTileIcon}
                resizeMode="contain"
              />
              <Text style={styles.gameTileTitle}>Storage Wars</Text>
            </LinearGradient>
          </Pressable>
        </View>

      </Animated.View>
      </Animated.View>
    </Animated.View>
    </Modal>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  morph: {
    position: 'absolute',
    overflow: 'hidden',
    zIndex: 50,
    elevation: 50,
  },
  // Native drag wrapper for the morph: dragY (native driver) lives
  // here, the JS-driven progress morph rect lives inside. Sharing one
  // style would mark progress 'native' after any swipe, and the next
  // JS progress animation would throw on device.
  dragShell: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    elevation: 50,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.xl,
  },
  label: {
    fontSize: 12,
    fontWeight: '500',
    color: palette.textFaint,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  // sw231: 2-column square app-icon grid.
  gamesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gameTile: {
    width: '47%',
    maxWidth: 168,
    aspectRatio: 1,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 201, 60, 0.28)',
  },
  gameTilePressed: {
    transform: [{ scale: 0.95 }],
  },
  gameTileGradient: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 16,
  },
  gameTileIcon: {
    width: 56,
    height: 56,
  },
  gameTileTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#FFFFFF',
    textAlign: 'center',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
