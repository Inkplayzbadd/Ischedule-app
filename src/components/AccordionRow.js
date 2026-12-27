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

/**
 * Accordion row: a tappable header (title + optional value + chevron)
 * that expands with a spring height animation to reveal content
 * below it. The chevron rotates from ▸ (closed) to ▾ (open) with the
 * same spring feel. Open state is controlled by the parent so only
 * one section in a group stays open at a time.
 */
export default function AccordionRow({
  title,
  valueLabel,
  open,
  onToggle,
  children,
}) {
  const [contentHeight, setContentHeight] = useState(0);
  const heightAnim = useRef(new Animated.Value(0)).current;
  const rotateAnim = useRef(new Animated.Value(open ? 1 : 0)).current;

  useEffect(() => {
    Animated.spring(heightAnim, {
      toValue: open ? contentHeight : 0,
      speed: 20,
      bounciness: 7,
      useNativeDriver: false,
    }).start();
  }, [open, contentHeight, heightAnim]);

  useEffect(() => {
    Animated.spring(rotateAnim, {
      toValue: open ? 1 : 0,
      speed: 20,
      bounciness: 7,
      useNativeDriver: false,
    }).start();
  }, [open, rotateAnim]);

  const chevronRotate = rotateAnim.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  return (
    <View style={styles.card}>
      <Pressable
        onPress={onToggle}
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityState={{ expanded: open }}
        style={({ pressed }) => [
          styles.header,
          pressed && styles.headerPressed,
        ]}
      >
        <Text style={styles.title}>{title}</Text>
        {valueLabel ? (
          <Text style={styles.value}>{valueLabel}</Text>
        ) : null}
        <Animated.View style={{ transform: [{ rotate: chevronRotate }] }}>
          <Ionicons name="chevron-forward" size={19} color={palette.text} />
        </Animated.View>
      </Pressable>

      <Animated.View style={[styles.body, { height: heightAnim }]}>
        <View
          onLayout={(event) => {
            const h = event.nativeEvent.layout.height;
            if (Math.abs(h - contentHeight) > 0.5) setContentHeight(h);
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
