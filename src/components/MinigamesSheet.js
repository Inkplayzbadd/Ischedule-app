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
            {/* sw235: true iOS app-icon squircle — full-bleed
                metallic vault door with corrugated grooves, a
                gold vault ring and the big coin; the label sits
                underneath the icon like a Home Screen app. */}
            <View style={styles.gameIcon}>
              <LinearGradient
                colors={['#3B4048', '#23262D', '#17191E']}
                start={{ x: 0, y: 0 }}
                end={{ x: 0, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.gameIconGrooves} pointerEvents="none">
                {[0, 1, 2, 3, 4, 5].map((groove) => (
                  <View key={groove} style={styles.gameGroove}>
                    <View style={styles.gameGrooveHighlight} />
                    <View style={styles.gameGrooveShadow} />
                  </View>
                ))}
              </View>
              <View style={styles.gameIconRing} pointerEvents="none" />
              <Image
                source={COIN_ICON}
                style={styles.gameTileIcon}
                resizeMode="contain"
              />
              <View style={styles.gameIconHighlight} pointerEvents="none" />
            </View>
            <Text style={styles.gameTileTitle}>Storage Wars</Text>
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
  // sw231: 2-column square app-icon grid.
  gamesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  gameTile: {
    alignItems: 'center',
  },
  gameTilePressed: {
    transform: [{ scale: 0.95 }],
  },
  gameIcon: {
    width: 112,
    height: 112,
    borderRadius: 26,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255, 201, 60, 0.38)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#F5C84C',
    shadowOpacity: 0.32,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 5,
  },
  gameIconGrooves: {
    position: 'absolute',
    left: 7,
    right: 7,
    top: 11,
    bottom: 11,
    justifyContent: 'space-between',
  },
  gameGroove: {
    height: 3,
  },
  gameGrooveHighlight: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  gameGrooveShadow: {
    height: 2,
    backgroundColor: 'rgba(0,0,0,0.30)',
  },
  gameIconRing: {
    position: 'absolute',
    left: 15,
    top: 15,
    width: 82,
    height: 82,
    borderRadius: 41,
    borderWidth: 2,
    borderColor: 'rgba(245, 200, 76, 0.32)',
  },
  gameIconHighlight: {
    position: 'absolute',
    top: 0,
    left: 2,
    right: 2,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  gameTileIcon: {
    width: 64,
    height: 64,
  },
  gameTileTitle: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '600',
    color: palette.text,
    textAlign: 'center',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
