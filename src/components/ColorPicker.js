import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { EVENT_COLORS, colorFor, palette, spacing } from '../theme';

const RAINBOW = ['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF', '#FF0000'];
const THUMB = 22;

function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

function hexToHsl(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: l * 100 };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s: s * 100, l: l * 100 };
}

function hslToHex(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const lig = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const part = (v) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/**
 * One draggable gradient bar. `onPick` receives a 0–1 fraction along
 * the bar; tapping jumps straight there, dragging scrubs.
 */
function GradientBar({ colors, fraction, thumbHex, onPick, label }) {
  const [width, setWidth] = useState(0);
  const widthRef = useRef(0);
  const originRef = useRef(0);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (event) => {
          const native = event.nativeEvent;
          originRef.current = native.pageX - (native.locationX || 0);
          if (widthRef.current > 0) {
            pickRef.current(clamp01((native.locationX || 0) / widthRef.current));
          }
        },
        onPanResponderMove: (event) => {
          if (widthRef.current > 0) {
            pickRef.current(
              clamp01((event.nativeEvent.pageX - originRef.current) / widthRef.current),
            );
          }
        },
      }),
    [],
  );

  const thumbLeft =
    width > 0 ? Math.max(0, Math.min(width - THUMB, fraction * width - THUMB / 2)) : 0;

  return (
    <View
      {...responder.panHandlers}
      style={styles.barHit}
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      onLayout={(event) => {
        const w = event.nativeEvent.layout.width;
        widthRef.current = w;
        setWidth(w);
      }}
    >
      <LinearGradient
        colors={colors}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={styles.bar}
      />
      {width > 0 ? (
        <View style={[styles.thumb, { left: thumbLeft }]}>
          <View style={[styles.thumbDot, { backgroundColor: thumbHex }]} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Colour choices for an event/todo: preset swatches, plus two gradient
 * bars (hue, then lightness) for picking any custom colour. Pure view
 * component — the parent owns state. `value` is a preset key or a
 * custom `#RRGGBB` hex.
 */
export default function ColorPicker({ value, onChange }) {
  const current = colorFor(value);
  const hsl = hexToHsl(current.hex);
  const hueRef = useRef(hsl.h);
  const lightRef = useRef(hsl.l);

  useEffect(() => {
    hueRef.current = hsl.h;
    lightRef.current = hsl.l;
  }, [hsl.h, hsl.l]);

  const pickHue = (fraction) => {
    const h = fraction * 360;
    hueRef.current = h;
    onChange(hslToHex(h, 100, lightRef.current));
  };

  const pickLightness = (fraction) => {
    const l = fraction * 100;
    lightRef.current = l;
    onChange(hslToHex(hueRef.current, 100, l));
  };

  const pureHue = hslToHex(hsl.h, 100, 50);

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
        <GradientBar
          colors={RAINBOW}
          fraction={hsl.h / 360}
          thumbHex={current.hex}
          onPick={pickHue}
          label="Custom colour hue"
        />
        <GradientBar
          colors={['#000000', pureHue, '#FFFFFF']}
          fraction={hsl.l / 100}
          thumbHex={current.hex}
          onPick={pickLightness}
          label="Custom colour lightness"
        />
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
  barHit: {
    height: 36,
    justifyContent: 'center',
  },
  bar: {
    height: 24,
    borderRadius: 12,
    overflow: 'hidden',
  },
  thumb: {
    position: 'absolute',
    top: 7,
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thumbDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
});
