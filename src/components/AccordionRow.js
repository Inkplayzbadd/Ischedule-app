import React, { useEffect, useRef } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';

// Opening animates maxHeight 0 -> MAX_EXPAND_HEIGHT (clipped by
// overflow hidden) instead of measuring the content and animating
// an explicit height: the body always lays out at its natural
// height, so Fabric/iOS never needs a measured value - the old
// measure-then-animate approach kept measuring 0 on device and
// expanded onto nothing. Content taller than the cap would clip;
// the tallest accordion body (the editor's time wheels) is far
// under it.
const MAX_EXPAND_HEIGHT = 800;

/**
 * Accordion row: a tappable header (title + optional value + chevron)
 * that expands with a spring height animation to reveal content
 * below it. By default the chevron rotates from ▸ (closed) to ▾
 * (open) with the same spring feel; with chevronMode="vertical" it
 * points down when closed and flips up when open (and the title may
 * be omitted, leaving just the arrow row). Open state is controlled
 * by the parent so only one section in a group stays open at a time.
 */
export default function AccordionRow({
  title,
  valueLabel,
  open,
  onToggle,
  chevronMode = 'side',
  accessibilityLabel,
  flat = false,
  headerAccessory = null,
  children,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const heightAnim = useRef(
    new Animated.Value(open ? MAX_EXPAND_HEIGHT : 0),
  ).current;
  const rotateAnim = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    animateExpand(heightAnim, open ? MAX_EXPAND_HEIGHT : 0, {
      spring: EXPAND_LAYOUT_SPRING,
      useNativeDriver: false,
    }).start();
  }, [open, heightAnim]);

  useEffect(() => {
    animateExpand(rotateAnim, open ? 1 : 0).start();
  }, [open, rotateAnim]);

  const chevronRotate = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  return (
    <View style={[styles.card, flat && styles.cardFlat]}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || title}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.header,
          pressed && styles.headerPressed,
        ]}
      >
        {title ? (
          <Text style={styles.title}>{title}</Text>
        ) : (
          <View style={{ flex: 1 }} />
        )}
        {valueLabel ? (
          <Text style={styles.value}>{valueLabel}</Text>
        ) : null}
        {headerAccessory}
        {chevronMode === 'vertical' ? (
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'}
            size={23}
            color={palette.text}
          />
        ) : (
          <Animated.View style={{ transform: [{ rotate: chevronRotate }] }}>
            <Ionicons name="chevron-forward" size={23} color={palette.text} />
          </Animated.View>
        )}
      </Pressable>

      <Animated.View style={[styles.body, { maxHeight: heightAnim }]}>
        <View
          pointerEvents={open ? 'auto' : 'none'}
          style={styles.bodyInner}
        >
          {children}
        </View>
      </Animated.View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  card: {
    borderRadius: radius.lg,
    backgroundColor: palette.bgElevated,
    overflow: 'hidden',
  },
  // Joined into a parent card (e.g. the editor's calendar card): no
  // own background/radius — the parent container provides the box.
  cardFlat: {
    borderRadius: 0,
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 52,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  headerPressed: {
    opacity: 0.8,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: palette.text,
  },
  value: {
    fontSize: 19,
    fontWeight: '600',
    color: palette.text,
  },
  body: {
    overflow: 'hidden',
  },
  bodyInner: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.md,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
