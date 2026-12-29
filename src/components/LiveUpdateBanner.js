import React, { useCallback, useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, radius, shadow, spacing, paletteLight, useTheme } from '../theme';

const AUTO_DISMISS_MS = 3000;
const LIME = '#B8F135';

/**
 * Small temporary pill that pops up from the bottom whenever a new build
 * goes live: a lime-green badge on the left, "Changes applied" text.
 * Slides up, lingers a few seconds, then glides back down on its own.
 * Tapping it dismisses it early.
 */
export default function LiveUpdateBanner({
  buildLabel,
  message = 'Changes applied',
  badgeColor = LIME,
  iconColor = '#14240A',
  accessibilityLabel,
  bottom,
  onDismiss,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const anim = useRef(new Animated.Value(0)).current;
  const dismissedRef = useRef(false);
  const timerRef = useRef(null);

  const dismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    Animated.timing(anim, {
      toValue: 0,
      duration: 280,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) onDismiss();
    });
  }, [anim, onDismiss]);

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration: 380,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    timerRef.current = setTimeout(dismiss, AUTO_DISMISS_MS);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [anim, dismiss]);

  const translateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [16, 0],
  });

  return (
    <View style={[styles.wrap, { bottom }]} pointerEvents="box-none">
      <Animated.View
        style={[
          styles.pill,
          { opacity: anim, transform: [{ translateY }] },
        ]}
      >
        <Pressable
          onPress={dismiss}
          accessibilityRole="alert"
          accessibilityLabel={
            accessibilityLabel ||
            `Changes applied. Live build ${buildLabel}. Tap to dismiss.`
          }
          style={styles.content}
        >
          <View style={[styles.limeBadge, { backgroundColor: badgeColor }]}>
            <Ionicons name="checkmark" size={13} color={iconColor} />
          </View>
          <Text style={styles.text} numberOfLines={1}>
            {message}
          </Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 50,
  },
  pill: {
    borderRadius: radius.pill,
    backgroundColor: palette.sheetGlass,
    overflow: 'hidden',
    ...shadow.card,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 1,
  },
  limeBadge: {
    width: 22,
    height: 22,
    borderRadius: radius.pill,
    backgroundColor: LIME,
    alignItems: 'center',
    justifyContent: 'center',
  },
  text: {
    fontSize: 13,
    fontWeight: '700',
    color: palette.text,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
