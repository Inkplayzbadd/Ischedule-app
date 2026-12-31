import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { formatMinutes } from '../utils/date';
import WheelColumn from './WheelColumn';

const PERIOD_ITEMS = ['AM', 'PM'];

const clampIndex = (index, count) =>
  Math.max(0, Math.min(count - 1, index));

/**
 * iPhone-alarm-style wheel time picker: hour / minute / AM-PM wheels.
 * Props mirror the old horizontal slider: label, value (minutes from
 * midnight), onChange(minutes).
 *
 * sw185: the columns are the shared WheelColumn (extracted from
 * TimerPage) — same rotateX drum curve, spring physics and
 * single-step mouse wheel as the Timers/Alarm wheels. This row
 * draws the one continuous selection pill (sw183) and the
 * top/bottom fade gradients, like TimerPage's wheelWrap; clock
 * columns pass unit="" so no unit labels show.
 */
export function TimeWheelFields({ value, onChange, onInteractionChange }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const hour24 = Math.floor(value / 60);
  const minute = value % 60;
  const isPM = hour24 >= 12;
  const hour12 = ((hour24 + 11) % 12) + 1;
  const fadeColor = palette.bgElevated;

  const handleHour = (index) => {
    const nextHour24 = ((index + 1) % 12) + (isPM ? 12 : 0);
    onChange(nextHour24 * 60 + minute);
  };

  const handleMinute = (index) => {
    onChange(hour24 * 60 + index * 5);
  };

  const handlePeriod = (index) => {
    const wantPM = index === 1;
    if (wantPM === isPM) return;
    onChange(((hour24 + 12) % 24) * 60 + minute);
  };

  return (
    <View style={styles.wheels}>
      {/* sw183/sw186: one continuous selection pill behind all
          three columns (same slim 34pt / radius-10 bar as
          TimerPage's Timers/Alarm wheels). */}
      <View style={styles.wheelPill} pointerEvents="none" />
      <WheelColumn
        count={12}
        value={hour12 - 1}
        labelOffset={1}
        unit=""
        unitBoxW={10}
        centerColor="#FFFFFF"
        sideColor={palette.text}
        onChange={handleHour}
        onInteractionChange={onInteractionChange}
      />
      <WheelColumn
        count={12}
        value={clampIndex(Math.round(minute / 5), 12)}
        pad
        unit=""
        unitBoxW={10}
        centerColor="#FFFFFF"
        sideColor={palette.text}
        onChange={handleMinute}
        onInteractionChange={onInteractionChange}
      />
      <View style={styles.periodColumn}>
        <WheelColumn
          count={2}
          clamp
          value={isPM ? 1 : 0}
          labels={PERIOD_ITEMS}
          unit=""
          unitBoxW={0}
          slotW={60}
          centerColor="#FFFFFF"
          sideColor={palette.text}
          onChange={handlePeriod}
          onInteractionChange={onInteractionChange}
        />
      </View>
      <LinearGradient
        colors={[fadeColor, 'transparent']}
        style={styles.wheelFadeTop}
        pointerEvents="none"
      />
      <LinearGradient
        colors={['transparent', fadeColor]}
        style={styles.wheelFadeBottom}
        pointerEvents="none"
      />
    </View>
  );
}

export default function TimeWheel({ label, value, onChange }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{formatMinutes(value)}</Text>
      </View>
      <TimeWheelFields value={value} onChange={onChange} />
    </View>
  );
}

function createStyles(palette) {
  const isLight = palette === paletteLight;
  return StyleSheet.create({
  wrap: {
    marginTop: spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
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
  wheels: {
    flexDirection: 'row',
    backgroundColor: palette.bgElevated,
    borderRadius: radius.lg,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  // sw183/sw186: unified single-pill centre bar — spans the whole
  // wheels row (TimerPage wheelPill/alarmWheelPill geometry:
  // slim 34pt tall, radius 10, centred on the middle row; the
  // spacing.xs term offsets the row's paddingVertical and 180 is
  // the shared wheel height, 5 rows x 36).
  wheelPill: {
    position: 'absolute',
    left: 6,
    right: 6,
    top: spacing.xs + (180 - 34) / 2,
    height: 34,
    borderRadius: 10,
    backgroundColor: isLight ? '#E7E7EC' : '#2C2C2E',
  },
  periodColumn: {
    width: 62,
  },
  // sw185: row-level fades like TimerPage's wheelWrap (the
  // shared columns themselves draw no gradients).
  wheelFadeTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: 44,
  },
  wheelFadeBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 44,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
