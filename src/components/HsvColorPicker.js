import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colorFor, palette, spacing, paletteLight, useTheme } from '../theme';

const RAINBOW = ['#FF0000', '#FFFF00', '#00FF00', '#00FFFF', '#0000FF', '#FF00FF', '#FF0000'];
const THUMB = 22;
// sw192: slimmer solid-white hue thumb (no inner dot).
const HUE_THUMB = 20;
const DEFAULT_SQUARE_HEIGHT = 120;

function clamp01(n) {
  return Math.max(0, Math.min(1, n));
}

function hexToHsv(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max === 0 ? 0 : d / max, v: max };
}

function hsvToHex(h, s, v) {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const val = clamp01(v);
  const c = val * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = val - c;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const part = (n) =>
    Math.round((n + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`.toUpperCase();
}

/**
 * HSV colour picker: a saturation/value square (X = saturation across,
 * Y = brightness down) with a draggable thumb, a hue slider beneath it,
 * and the selected colour shown as hex. Dragging either control updates
 * in real time and reports a `#RRGGBB` hex via `onChange`. `value` may
 * be a preset colour key or a hex string (see theme.colorFor).
 */
export default function HsvColorPicker({ value, onChange, squareHeight = DEFAULT_SQUARE_HEIGHT }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const current = colorFor(value);
  const hsv = hexToHsv(current.hex);

  const hueRef = useRef(hsv.h);
  const satRef = useRef(hsv.s);
  const valRef = useRef(hsv.v);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });
  useEffect(() => {
    hueRef.current = hsv.h;
    satRef.current = hsv.s;
    valRef.current = hsv.v;
  }, [hsv.h, hsv.s, hsv.v]);

  const emit = useCallback((h, s, v) => {
    hueRef.current = h;
    satRef.current = s;
    valRef.current = v;
    const cb = onChangeRef.current;
    if (cb) cb(hsvToHex(h, s, v));
  }, []);

  // --- Saturation/value square ---
  const squareSizeRef = useRef({ width: 0, height: squareHeight });
  const squareOriginRef = useRef({ x: 0, y: 0 });
  const [squareWidth, setSquareWidth] = useState(0);

  const pickSquare = useCallback(
    (x, y) => {
      const { width, height } = squareSizeRef.current;
      if (width <= 0 || height <= 0) return;
      emit(hueRef.current, clamp01(x / width), 1 - clamp01(y / height));
    },
    [emit],
  );

  const squareResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          const native = event.nativeEvent;
          squareOriginRef.current = {
            x: native.pageX - (native.locationX || 0),
            y: native.pageY - (native.locationY || 0),
          };
          pickSquare(native.locationX || 0, native.locationY || 0);
        },
        onPanResponderMove: (event) => {
          const native = event.nativeEvent;
          pickSquare(
            native.pageX - squareOriginRef.current.x,
            native.pageY - squareOriginRef.current.y,
          );
        },
      }),
    [pickSquare],
  );

  // --- Hue slider ---
  const hueSizeRef = useRef({ width: 0 });
  const hueOriginXRef = useRef(0);
  const [hueWidth, setHueWidth] = useState(0);

  const pickHue = useCallback(
    (x) => {
      const { width } = hueSizeRef.current;
      if (width <= 0) return;
      emit(clamp01(x / width) * 360, satRef.current, valRef.current);
    },
    [emit],
  );

  const hueResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          const native = event.nativeEvent;
          hueOriginXRef.current = native.pageX - (native.locationX || 0);
          pickHue(native.locationX || 0);
        },
        onPanResponderMove: (event) => {
          pickHue(event.nativeEvent.pageX - hueOriginXRef.current);
        },
      }),
    [pickHue],
  );

  const pureHue = hsvToHex(hsv.h, 1, 1);
  const squareThumbLeft =
    squareWidth > 0
      ? Math.max(0, Math.min(squareWidth - THUMB, hsv.s * squareWidth - THUMB / 2))
      : 0;
  const squareThumbTop = Math.max(
    0,
    Math.min(squareHeight - THUMB, (1 - hsv.v) * squareHeight - THUMB / 2),
  );
  const hueThumbLeft =
    hueWidth > 0
      ? Math.max(0, Math.min(hueWidth - HUE_THUMB, (hsv.h / 360) * hueWidth - HUE_THUMB / 2))
      : 0;

  return (
    <View>
      <View
        {...squareResponder.panHandlers}
        style={[styles.square, { height: squareHeight }]}
        accessibilityRole="adjustable"
        accessibilityLabel="Saturation and brightness picker"
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          squareSizeRef.current = { width, height };
          setSquareWidth(width);
        }}
      >
        <LinearGradient
          colors={['#FFFFFF', pureHue]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={styles.squareLayer}
        />
        <LinearGradient
          colors={['rgba(0,0,0,0)', '#000000']}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={styles.squareLayer}
        />
        <View
          pointerEvents="none"
          style={[styles.thumb, { left: squareThumbLeft, top: squareThumbTop }]}
        >
          <View style={[styles.thumbDot, { backgroundColor: current.hex }]} />
        </View>
      </View>

      <View style={styles.hueRow}>
        <View
          {...hueResponder.panHandlers}
          style={styles.hueHit}
          accessibilityRole="adjustable"
          accessibilityLabel="Hue picker"
          onLayout={(event) => {
            const { width } = event.nativeEvent.layout;
            hueSizeRef.current = { width };
            setHueWidth(width);
          }}
        >
          <LinearGradient
            colors={RAINBOW}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.hueBar}
          />
          {hueWidth > 0 ? (
            <View
              pointerEvents="none"
              style={[styles.thumb, styles.hueThumb, { left: hueThumbLeft }]}
            />
          ) : null}
        </View>

        {/* sw192: compact hex badge inline with the hue slider */}
        <View style={styles.hexBadge}>
          <View style={[styles.preview, { backgroundColor: current.hex }]} />
          <Text style={styles.hexText}>{current.hex.toUpperCase()}</Text>
        </View>
      </View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  // sw192: clean 120pt box (height via squareHeight prop) with a
  // subtle 1px light border.
  square: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    overflow: 'hidden',
  },
  squareLayer: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  hueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  hueHit: {
    flex: 1,
    height: 36,
    justifyContent: 'center',
  },
  hueBar: {
    height: 14,
    borderRadius: 7,
    overflow: 'hidden',
  },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hueThumb: {
    width: HUE_THUMB,
    height: HUE_THUMB,
    borderRadius: HUE_THUMB / 2,
    top: 8,
  },
  thumbDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
  },
  // sw192: compact badge sitting inline right of the hue slider.
  hexBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: palette.surface3,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  preview: {
    width: 12,
    height: 12,
    borderRadius: 4,
  },
  hexText: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.5,
    color: palette.text,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
