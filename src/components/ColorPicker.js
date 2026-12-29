import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { EVENT_COLORS, colorFor, palette, spacing, paletteLight, useTheme } from '../theme';
import { GlossSheenFill } from './AccentGlossFill';
import HsvColorPicker from './HsvColorPicker';
import useRecentColors from '../hooks/useRecentColors';

/**
 * Colour choices for an event/todo: preset swatches, then (after a
 * thin divider at the right of the presets) the last 3 colours picked
 * anywhere, plus an HSV picker (saturation/value square + hue slider,
 * live hex output) for picking any custom colour. Pure view component
 * — the parent owns the selected value; picks are remembered as
 * recents via useRecentColors.
 * `value` is a preset key or a custom `#RRGGBB` hex.
 */
export default function ColorPicker({ value, onChange }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const current = colorFor(value);
  const { recents, record } = useRecentColors();

  const handlePreset = (color) => {
    record(color.key, { immediate: true });
    onChange(color.key);
  };

  const handleRecent = (recent) => {
    record(recent, { immediate: true });
    onChange(recent);
  };

  const handleHsvChange = (next) => {
    // HSV drags fire continuously — remember only the settled colour.
    record(next);
    onChange(next);
  };

  return (
    <View>
      <View style={styles.row}>
        {EVENT_COLORS.map((color) => {
          const selected = color.key === value;
          return (
            <Pressable
              key={color.key}
              onPress={() => handlePreset(color)}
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
              <GlossSheenFill />
              {selected ? <Ionicons name="checkmark" size={17} color="#0B0D12" /> : null}
            </Pressable>
          );
        })}

        {recents.length > 0 ? (
          <>
            <View style={styles.divider} />
            {recents.map((recent) => {
              const recentColor = colorFor(recent);
              const selected = recent === value;
              return (
                <Pressable
                  key={`recent-${recent}`}
                  onPress={() => handleRecent(recent)}
                  accessibilityRole="button"
                  accessibilityLabel={`Recent color ${recentColor.label}`}
                  accessibilityState={{ selected }}
                  hitSlop={6}
                  style={({ pressed }) => [
                    styles.swatch,
                    styles.recentSwatch,
                    { backgroundColor: recentColor.hex },
                    pressed && styles.swatchPressed,
                  ]}
                >
                  <GlossSheenFill />
                  {selected ? (
                    <Ionicons name="checkmark" size={17} color="#0B0D12" />
                  ) : null}
                </Pressable>
              );
            })}
          </>
        ) : null}
      </View>

      <Text style={styles.label}>{current.label}</Text>

      <View style={styles.section}>
        <HsvColorPicker value={value} onChange={handleHsvChange} />
      </View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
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
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Recent swatches read slightly smaller than the presets they sit
  // beside; the thin line between the two groups separates them.
  recentSwatch: {
    width: 30,
    height: 30,
    borderRadius: 15,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 34,
    backgroundColor: palette.separator,
    marginHorizontal: spacing.xs,
  },
  swatchPressed: {
    transform: [{ scale: 0.92 }],
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
    marginTop: spacing.xs,
  },
  section: {
    marginTop: spacing.md,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
