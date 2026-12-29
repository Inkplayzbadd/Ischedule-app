import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colorFor, palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';
import useInstantPress from '../utils/useInstantPress';

/**
 * Assignments overview, presented full-screen with the same
 * shared-element morph as Settings: the surface grows out of the
 * share button that was pressed (`origin` rect in window
 * coordinates) until it covers the whole screen, and collapses back
 * on close. Dragging the header down also dismisses.
 *
 * `groups` is the compiled list of categories with their OPEN
 * (unchecked) assignments only - checked-off items are excluded by
 * the caller.
 */
export default function AssignmentsOverview({ visible, origin, groups, onClose, onShare }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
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
    // Shared expand spring (layout flavour: the morph rect spans
    // the whole window, so it glides in without overshooting).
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

  const totalOpen = useMemo(
    () => (groups || []).reduce((sum, group) => sum + group.items.length, 0),
    [groups],
  );

  if (!rendered) return null;

  const source = origin || {
    x: windowWidth - 48,
    y: 24,
    width: 32,
    height: 32,
  };
  const morph = (from, to) =>
    progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });

  return (
    <Modal
      transparent
      animationType="none"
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
          <Text style={styles.heading}>Ink's list</Text>
          <Pressable
            {...closePress}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close assignments overview"
            style={({ pressed }) => [
              styles.closeButton,
              pressed && styles.closeButtonPressed,
            ]}
          >
            <Ionicons name="close" size={25} color={palette.textDim} />
          </Pressable>
        </View>

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          decelerationRate="normal"
          showsVerticalScrollIndicator
          indicatorStyle="white"
        >
          {groups.length === 0 ? (
            <View style={styles.empty}>
              <Ionicons
                name="checkmark-circle-outline"
                size={44}
                color={palette.textFaint}
              />
              <Text style={styles.emptyTitle}>All checked off</Text>
            </View>
          ) : (
            groups.map((group) => {
              const hex = colorFor(group.colorKey).hex;
              return (
                <View key={group.key} style={styles.card}>
                  <View style={styles.cardHeader}>
                    <View style={[styles.dot, { backgroundColor: hex }]} />
                    <Text style={styles.cardTitle} numberOfLines={1}>
                      {group.category}
                    </Text>
                  </View>
                  {group.items.map((todo) => (
                    <View key={todo.id} style={styles.itemRow}>
                      <View
                        style={[styles.bullet, { borderColor: hex }]}
                      />
                      <Text style={styles.itemText}>{todo.title}</Text>
                    </View>
                  ))}
                </View>
              );
            })
          )}
        </ScrollView>

        {totalOpen > 0 ? (
          <Pressable
            onPress={onShare}
            accessibilityRole="button"
            accessibilityLabel="Share assignments list"
            style={({ pressed }) => [
              styles.shareButton,
              pressed && styles.shareButtonPressed,
            ]}
          >
            <Ionicons name="share-outline" size={22} color={palette.onAccent} />
            <Text style={styles.shareButtonText}>Share list</Text>
          </Pressable>
        ) : null}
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
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: spacing.lg,
  },
  card: {
    borderRadius: radius.lg,
    backgroundColor: palette.surface2,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    marginBottom: spacing.md,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: spacing.xs,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  cardTitle: {
    flex: 1,
    fontSize: 13,
    marginTop: 2,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: palette.text,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 34,
    paddingVertical: 4,
  },
  bullet: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    borderWidth: 2,
    flexShrink: 0,
  },
  itemText: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: palette.text,
  },
  empty: {
    alignItems: 'center',
    paddingTop: spacing.xxl * 2,
    gap: spacing.sm,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: palette.text,
    marginTop: spacing.sm,
  },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 52,
    borderRadius: radius.md,
    backgroundColor: palette.accent,
    marginTop: spacing.md,
  },
  shareButtonPressed: {
    backgroundColor: palette.accentDeep,
  },
  shareButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: palette.onAccent,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
