import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, spacing } from '../theme';
import { EXPAND_LAYOUT_SPRING, animateExpand } from '../utils/motion';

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
  children,
}) {
  const [contentHeight, setContentHeight] = useState(0);
  // Until the content has been measured once, the body renders at
  // auto height (transparent) instead of height 0: on iOS/Fabric a
  // child clipped inside a height-0 container may never get a
  // layout pass, which left contentHeight at 0 and the expansion
  // opening onto nothing.
  const [hasMeasured, setHasMeasured] = useState(false);
  const heightAnim = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    animateExpand(heightAnim, open ? contentHeight : 0, {
      spring: EXPAND_LAYOUT_SPRING,
      useNativeDriver: false,
    }).start();
  }, [open, contentHeight, heightAnim]);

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

      <Animated.View
        style={[
          styles.body,
          hasMeasured
            ? { height: heightAnim }
            : { opacity: 0, height: undefined },
        ]}
      >
        <View
          onLayout={(event) => {
            const h = event.nativeEvent.layout.height;
            if (Math.abs(h - contentHeight) > 0.5) setContentHeight(h);
            if (!hasMeasured) setHasMeasured(true);
          }}
          style={styles.bodyInner}
        >
          {children}
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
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
    fontWeight: '700',
    color: palette.text,
  },
  value: {
    fontSize: 14,
    fontWeight: '600',
    color: palette.textFaint,
  },
  body: {
    overflow: 'hidden',
  },
  bodyInner: {
    paddingHorizontal: spacing.sm,
    paddingBottom: spacing.md,
  },
});
