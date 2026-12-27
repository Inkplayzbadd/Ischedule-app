import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { palette, spacing } from '../theme';
import { formatMinutes } from '../utils/date';

const MAX_MINUTES = 24 * 60;
const SNAP = 5; // minutes
const TICK_LABELS = [
  { hour: 0, label: '12a' },
  { hour: 3, label: '3a' },
  { hour: 6, label: '6a' },
  { hour: 9, label: '9a' },
  { hour: 12, label: '12p' },
  { hour: 15, label: '3p' },
  { hour: 18, label: '6p' },
  { hour: 21, label: '9p' },
  { hour: 24, label: '12a' },
];

/**
 * Horizontal time slider in the style of a scrubber: drag the thumb
 * (or tap anywhere on the track) to set the time, snapping to 5-minute
 * steps across the full day. Ticks every hour, labels every 3 hours.
 */
export default function TimeSlider({ label, value, onChange }) {
  const [trackWidth, setTrackWidth] = useState(0);
  const trackRef = useRef(null);
  const pageXRef = useRef(0);
  const widthRef = useRef(0);
  const lastXRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const applyPosition = (x) => {
    const width = widthRef.current;
    if (width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (x - pageXRef.current) / width));
    const raw = ratio * MAX_MINUTES;
    const snapped = Math.max(
      0,
      Math.min(MAX_MINUTES - SNAP, Math.round(raw / SNAP) * SNAP),
    );
    onChangeRef.current(snapped);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (_event, gesture) => {
          lastXRef.current = gesture.moveX;
          trackRef.current?.measure((_fx, _fy, w, _h, px) => {
            pageXRef.current = px;
            if (w > 0) widthRef.current = w;
            if (lastXRef.current !== null) applyPosition(lastXRef.current);
          });
          applyPosition(gesture.moveX);
        },
        onPanResponderMove: (_event, gesture) => {
          lastXRef.current = gesture.moveX;
          applyPosition(gesture.moveX);
        },
        onPanResponderRelease: () => {
          lastXRef.current = null;
        },
        onPanResponderTerminate: () => {
          lastXRef.current = null;
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const percent = Math.max(0, Math.min(1, value / MAX_MINUTES));

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{formatMinutes(value)}</Text>
      </View>

      <View
        ref={trackRef}
        {...panResponder.panHandlers}
        style={styles.trackArea}
        accessibilityRole="adjustable"
        accessibilityLabel={`${label} time slider`}
        accessibilityValue={{ min: 0, max: MAX_MINUTES - SNAP, now: value, text: formatMinutes(value) }}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'increment') {
            onChange(Math.min(MAX_MINUTES - SNAP, value + 15));
          } else if (event.nativeEvent.actionName === 'decrement') {
            onChange(Math.max(0, value - 15));
          }
        }}
        onLayout={(event) => {
          const w = event.nativeEvent.layout.width;
          widthRef.current = w;
          if (Math.abs(w - trackWidth) > 0.5) setTrackWidth(w);
        }}
      >
        {/* track + filled portion */}
        <View style={styles.track} />
        {percent > 0 ? (
          <View style={[styles.fill, { width: `${percent * 100}%` }]} />
        ) : null}

        {/* hourly ticks */}
        {Array.from({ length: 25 }, (_, hour) => (
          <View
            key={hour}
            style={[
              styles.tick,
              hour % 3 === 0 ? styles.tickMajor : null,
              { left: `${(hour / 24) * 100}%` },
            ]}
          />
        ))}

        {/* thumb */}
        <View
          style={[
            styles.thumb,
            { left: `${percent * 100}%`, marginLeft: -13 },
          ]}
        >
          <View style={styles.thumbDot} />
        </View>
      </View>

      <View style={styles.tickLabels}>
        {TICK_LABELS.map(({ hour, label: tickLabel }) => (
          <Text
            key={`${hour}-${tickLabel}`}
            style={[styles.tickLabel, { left: `${(hour / 24) * 100}%` }]}
          >
            {tickLabel}
          </Text>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: palette.text,
  },
  value: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: 0.2,
    color: palette.text,
  },
  trackArea: {
    height: 44,
    justifyContent: 'center',
  },
  track: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.surface3,
  },
  fill: {
    position: 'absolute',
    left: 0,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.accent,
  },
  tick: {
    position: 'absolute',
    width: 1,
    height: 6,
    marginLeft: -0.5,
    backgroundColor: palette.borderStrong,
    opacity: 0.55,
  },
  tickMajor: {
    height: 9,
    opacity: 0.9,
  },
  thumb: {
    position: 'absolute',
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.4,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  thumbDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: palette.accent,
  },
  tickLabels: {
    height: 14,
  },
  tickLabel: {
    position: 'absolute',
    width: 24,
    marginLeft: -12,
    textAlign: 'center',
    fontSize: 9,
    fontWeight: '600',
    color: palette.textFaint,
  },
});
