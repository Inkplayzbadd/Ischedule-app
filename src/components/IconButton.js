import React from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { palette } from '../theme';

/**
 * Flat circular icon button used throughout the header and week
 * navigation.
 */
export default function IconButton({
  name,
  onPress,
  size = 24,
  color = palette.text,
  style,
  disabled = false,
  hitSlop = 8,
  label,
  active = false,
}) {
  return (
    <Pressable
      onPress={onPress}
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
        color={disabled ? palette.textFaint : color}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
