import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette, paletteLight, useTheme } from '../theme';
import useInstantPress from '../utils/useInstantPress';

/**
 * Flat circular icon button used throughout the header and week
 * navigation. Fires on press-in (no release delay) unless
 * `immediate={false}` - buttons sitting inside a swipe zone (the
 * week chevrons) keep release-based presses so a sideways swipe
 * starting on them pages the month instead of also stepping.
 */
export default function IconButton({
  name,
  onPress,
  size = 24,
  color,
  style,
  disabled = false,
  hitSlop = 8,
  label,
  active = false,
  immediate = true,
}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const iconColor = color || palette.text;
  const instantPress = useInstantPress(onPress);
  return (
    <Pressable
      {...(immediate ? instantPress : { onPress })}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label || name}
      accessibilityState={{ disabled, selected: active }}
      style={({ pressed }) => [
        styles.base,
        active && styles.baseActive,
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Ionicons
        name={name}
        size={size}
        color={disabled ? palette.textFaint : iconColor}
      />
    </Pressable>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  base: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: palette.glass,
    overflow: 'hidden',
  },
  baseActive: {
    backgroundColor: palette.surface2,
  },
  pressed: {
    backgroundColor: palette.glassStrong,
    transform: [{ scale: 0.94 }],
  },
  disabled: {
    opacity: 0.42,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
