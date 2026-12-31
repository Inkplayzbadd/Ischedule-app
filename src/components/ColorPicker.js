import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { EVENT_COLORS, colorFor, isHexColor, palette, spacing, paletteLight, useTheme } from '../theme';
import HsvColorPicker from './HsvColorPicker';
import useRecentColors from '../hooks/useRecentColors';

const SPECTRUM = ['#FF3B30', '#FF9500', '#FFCC00', '#34C759', '#007AFF', '#AF52DE'];

/**
 * Colour choices for an event/todo — sw192 sleek native-iOS
 * redesign: clean flat 30pt preset swatches (no glossy gradient)
 * with a crisp 2px white outer ring (padding 3) marking the
 * selection instead of an inner checkmark; the last 3 colours
 * picked anywhere sit after a thin divider; and a multicolor
 * spectrum circle at the end of the row toggles the custom HSV
 * picker (saturation/value box + hue slider, live hex badge)
 * open/closed. The custom section starts collapsed unless the
 * current value is itself a custom hex, and picking a
 * preset/recent collapses it again. Pure view component — the
 * parent owns the selected value; picks are remembered as
 * recents via useRecentColors.
 * `value` is a preset key or a custom `#RRGGBB` hex.
 */
export default function ColorPicker({ value, onChange, showRecents = true }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const current = colorFor(value);
  const { recents, record } = useRecentColors();
  const isPresetValue = EVENT_COLORS.some((color) => color.key === value);
  const isHexValue = isHexColor(value);
  // sw195: a fresh Add Event starts with no colour selected
  // (value ''); only a preset key or a custom hex counts as a
  // selection — no preset ring, no spectrum ring, picker closed.
  const hasSelection = isPresetValue || isHexValue;
  // Spectrum ring lights up for a custom hex that is not simply
  // the recent swatch currently picked.
  const spectrumSelected = isHexValue && !recents.includes(value);
  const [customOpen, setCustomOpen] = useState(() => isHexValue);

  // An external reset to a preset (or to no colour, on Add Event)
  // collapses the custom section. Toggling the spectrum open does
  // not change `value`, so manual opening is unaffected;
  // preset/recent picks also close it directly.
  useEffect(() => {
    if (isPresetValue || !hasSelection) setCustomOpen(false);
  }, [isPresetValue, hasSelection]);

  const handlePreset = (color) => {
    record(color.key, { immediate: true });
    setCustomOpen(false);
    onChange(color.key);
  };

  const handleRecent = (recent) => {
    record(recent, { immediate: true });
    setCustomOpen(false);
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
                selected && styles.swatchSelected,
                pressed && styles.swatchPressed,
              ]}
            >
              <View style={[styles.swatchInner, { backgroundColor: color.hex }]} />
            </Pressable>
          );
        })}

        {showRecents && recents.length > 0 ? (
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
                    selected && styles.swatchSelected,
                    pressed && styles.swatchPressed,
                  ]}
                >
                  <View style={[styles.swatchInner, { backgroundColor: recentColor.hex }]} />
                </Pressable>
              );
            })}
          </>
        ) : null}

        {/* sw192: spectrum trigger — toggles the custom picker. */}
        <Pressable
          onPress={() => setCustomOpen((prev) => !prev)}
          accessibilityRole="button"
          accessibilityLabel="Custom color"
          accessibilityState={{ selected: spectrumSelected, expanded: customOpen }}
          hitSlop={6}
          style={({ pressed }) => [
            styles.swatch,
            spectrumSelected && styles.swatchSelected,
            pressed && styles.swatchPressed,
          ]}
        >
          <LinearGradient
            colors={SPECTRUM}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.swatchInner}
          />
        </Pressable>
      </View>

      {hasSelection ? <Text style={styles.label}>{current.label}</Text> : null}

      {customOpen ? (
        <View style={styles.section}>
          <HsvColorPicker value={value} onChange={handleHsvChange} />
        </View>
      ) : null}
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  // sw197: circles spread evenly on one line (6 presets +
  // spectrum; recents off in the editor) - never wraps or clips.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'nowrap',
  },
  // sw192: outer wrapper carries the selection ring — 3pt padding
  // inside a 2px white border (border transparent when unselected
  // so the swatches never shift); the flat colour sits inside.
  swatch: {
    padding: 3,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swatchSelected: {
    borderColor: '#FFFFFF',
  },
  swatchInner: {
    width: 30,
    height: 30,
    borderRadius: 15,
    overflow: 'hidden',
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 40,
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
