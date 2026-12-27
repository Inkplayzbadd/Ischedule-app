import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EVENT_COLORS, colorFor, palette, spacing } from '../theme';
import HsvColorPicker from './HsvColorPicker';

/**
 * Colour choices for an event/todo: preset swatches, plus an HSV picker
 * (saturation/value square + hue slider, live hex output) for picking
 * any custom colour. Pure view component — the parent owns state.
 * `value` is a preset key or a custom `#RRGGBB` hex.
 */
export default function ColorPicker({ value, onChange }) {
  const current = colorFor(value);

  return (
    <View>
      <View style={styles.row}>
        {EVENT_COLORS.map((color) => {
          const selected = color.key === value;
          return (
            <Pressable
              key={color.key}
              onPress={() => onChange(color.key)}
              accessibilityRole="button"
              accessibilityLabel={`${color.label} color`}
              accessibilityState={{ selected }}
              hitSlop={6}
              style={({ pressed }) => [
                styles.swatch,
                { backgroundColor: color.hex },
                pressed && styles.swatchPressed,
              ]}
            >
              {selected ? <Ionicons name="checkmark" size={16} color="#0B0D12" /> : null}
            </Pressable>
          );
        })}
        <Text style={styles.label}>{current.label}</Text>
      </View>

      <View style={styles.section}>
        <HsvColorPicker value={value} onChange={onChange} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  swatch: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchPressed: {
    transform: [{ scale: 0.92 }],
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
    marginLeft: 4,
  },
  section: {
    marginTop: spacing.md,
  },
});
