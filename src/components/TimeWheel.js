import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { palette, radius, spacing, paletteLight, useTheme } from '../theme';
import { formatMinutes } from '../utils/date';

const ITEM_H = 36;
const VISIBLE = 5;
const WHEEL_H = ITEM_H * VISIBLE;
const CENTER_SLOT = Math.floor(VISIBLE / 2);

const HOUR_ITEMS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTE_ITEMS = Array.from({ length: 12 }, (_, i) =>
  String(i * 5).padStart(2, '0'),
);
const PERIOD_ITEMS = ['AM', 'PM'];

const clampIndex = (index, count) =>
  Math.max(0, Math.min(count - 1, index));

/**
 * One vertical wheel column: flick it and it keeps scrolling with
 * momentum, decelerates, then snaps to the nearest item. A haptic
 * tick fires each time a new item crosses the centre line; the
 * centred item is bold/full-opacity and neighbours fade out.
 */
function WheelColumn({ items, selectedIndex, onSelectIndex, style }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const count = items.length;
  const maxOffset = (count - 1) * ITEM_H;
  const [offset, setOffset] = useState(selectedIndex * ITEM_H);
  const offsetRef = useRef(offset);
  const draggingRef = useRef(false);
  const animatingRef = useRef(false);
  const rafRef = useRef(null);
  const lastNotifiedRef = useRef(selectedIndex);
  const lastTickRef = useRef(0);
  const wheelRef = useRef(null);
  const wheelTargetRef = useRef(selectedIndex * ITEM_H);
  const wheelSamplesRef = useRef([]);
  const wheelSnapTimerRef = useRef(null);
  const wheelActiveRef = useRef(false);
  const lastWheelAtRef = useRef(0);
  const onSelectRef = useRef(onSelectIndex);
  onSelectRef.current = onSelectIndex;

  const currentIndex = clampIndex(Math.round(offset / ITEM_H), count);

  const updateOffset = (value) => {
    offsetRef.current = value;
    setOffset(value);
  };

  // New value crossing the centre line: tell the parent + haptic tick.
  useEffect(() => {
    if (currentIndex === lastNotifiedRef.current) return;
    lastNotifiedRef.current = currentIndex;
    const now = Date.now();
    if (now - lastTickRef.current > 24) {
      lastTickRef.current = now;
      try {
        const tick = Haptics.selectionAsync();
        if (tick && typeof tick.catch === 'function') tick.catch(() => {});
      } catch (e) {
        // No haptics on this device/browser - the tick is a nicety.
      }
    }
    onSelectRef.current(currentIndex);
  }, [currentIndex]);

  const cancelAnimation = () => {
    if (rafRef.current != null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    animatingRef.current = false;
  };

  const tweenTo = (target, duration = 320) => {
    cancelAnimation();
    wheelTargetRef.current = Math.max(0, Math.min(maxOffset, target));
    const from = offsetRef.current;
    const to = Math.max(0, Math.min(maxOffset, target));
    const distance = Math.abs(to - from);
    if (distance < 0.5) {
      updateOffset(to);
      return;
    }
    const clampedDuration = Math.max(180, Math.min(600, duration));
    const startedAt = Date.now();
    animatingRef.current = true;
    const step = () => {
      const t = Math.min(1, (Date.now() - startedAt) / clampedDuration);
      const eased = 1 - Math.pow(1 - t, 3);
      updateOffset(from + (to - from) * eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        animatingRef.current = false;
        updateOffset(to);
      }
    };
    rafRef.current = requestAnimationFrame(step);
  };
  const tweenToRef = useRef(tweenTo);
  tweenToRef.current = tweenTo;

  // Follow outside changes (presets, the other wheels, seeding) -
  // but never fight a drag or an in-flight momentum tween.
  useEffect(() => {
    if (draggingRef.current || animatingRef.current || wheelActiveRef.current) return undefined;
    const target = selectedIndex * ITEM_H;
    if (Math.abs(target - offsetRef.current) > 0.5) {
      tweenToRef.current(target, 260);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedIndex]);

  useEffect(
    () => () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  // Mouse wheel (web): scrolling over a wheel spins it with momentum
  // and a snap, instead of scrolling the editor page underneath -
  // so times can be set by scrolling, not only press-and-drag.
  useEffect(() => {
    if (Platform.OS !== 'web') return undefined;
    const node = wheelRef.current;
    if (!node || typeof node.addEventListener !== 'function') return undefined;
    const onWheel = (event) => {
      event.preventDefault();
      cancelAnimation();
      draggingRef.current = false;
      wheelActiveRef.current = true;
      const now = Date.now();
      if (now - lastWheelAtRef.current > 350) {
        wheelTargetRef.current = offsetRef.current;
      }
      lastWheelAtRef.current = now;
      const scale = event.deltaMode === 1 ? 33 : 1;
      const delta = (event.deltaY || 0) * scale;
      if (!delta) return;
      wheelTargetRef.current = Math.max(
        0,
        Math.min(maxOffset, wheelTargetRef.current + delta),
      );
      updateOffset(wheelTargetRef.current);
      wheelSamplesRef.current.push({ d: delta, t: now });
      wheelSamplesRef.current = wheelSamplesRef.current.filter(
        (sample) => now - sample.t < 200,
      );
      if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
      wheelSnapTimerRef.current = setTimeout(() => {
        const samples = wheelSamplesRef.current;
        let velocity = 0; // px per ms in the offset direction
        if (samples.length > 1) {
          const first = samples[0];
          const last = samples[samples.length - 1];
          if (last.t > first.t) {
            velocity =
              samples.reduce((sum, sample) => sum + sample.d, 0) /
              (last.t - first.t);
          }
        }
        const projected = wheelTargetRef.current + velocity * 160;
        const snapIndex = clampIndex(Math.round(projected / ITEM_H), count);
        wheelActiveRef.current = false;
        tweenTo(snapIndex * ITEM_H, 240);
        wheelSamplesRef.current = [];
      }, 110);
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      node.removeEventListener('wheel', onWheel);
      if (wheelSnapTimerRef.current) clearTimeout(wheelSnapTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, maxOffset]);

  const startYRef = useRef(0);
  const startOffsetRef = useRef(0);
  const samplesRef = useRef([]);

  const snapFromRelease = () => {
    // Flick velocity from the last ~120ms of samples (px per second).
    const samples = samplesRef.current;
    const now = Date.now();
    let first = samples[0];
    for (const sample of samples) {
      if (now - sample.t <= 140) {
        first = sample;
        break;
      }
    }
    const last = samples[samples.length - 1];
    let velocity = 0;
    if (first && last && last.t > first.t) {
      velocity = ((last.y - first.y) / (last.t - first.t)) * 1000;
    }
    // Finger moving up = content scrolling forward.
    const projected = offsetRef.current - velocity * 0.24;
    const snapIndex = clampIndex(Math.round(projected / ITEM_H), count);
    tweenTo(snapIndex * ITEM_H, 260 + Math.abs(snapIndex * ITEM_H - offsetRef.current) * 0.35);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        // iOS: the editor sheet is a ScrollView whose native pan
        // recognizer would otherwise steal the wheel drag the
        // moment it starts (the wheel appeared broken in the iOS
        // build while web worked). Once the wheel claims a drag,
        // refuse termination so the sheet stays put.
        onPanResponderTerminationRequest: () => false,
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dy) > 3,
        onPanResponderGrant: (_event, gesture) => {
          cancelAnimation();
          draggingRef.current = true;
          wheelTargetRef.current = offsetRef.current;
          startYRef.current = gesture.y0;
          startOffsetRef.current = offsetRef.current;
          samplesRef.current = [{ y: gesture.moveY, t: Date.now() }];
        },
        onPanResponderMove: (_event, gesture) => {
          samplesRef.current.push({ y: gesture.moveY, t: Date.now() });
          if (samplesRef.current.length > 24) samplesRef.current.shift();
          const dy = gesture.moveY - startYRef.current;
          const next = startOffsetRef.current - dy;
          updateOffset(Math.max(0, Math.min(maxOffset, next)));
          wheelTargetRef.current = offsetRef.current;
        },
        onPanResponderRelease: () => {
          draggingRef.current = false;
          snapFromRelease();
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          const snapIndex = clampIndex(
            Math.round(offsetRef.current / ITEM_H),
            count,
          );
          tweenTo(snapIndex * ITEM_H, 220);
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [count, maxOffset],
  );

  const itemStyleFor = (index) => {
    const distance = Math.abs(index - currentIndex);
    if (distance === 0) return styles.itemTextCenter;
    if (distance === 1) return styles.itemTextNear;
    if (distance === 2) return styles.itemTextFar;
    return styles.itemTextGhost;
  };

  return (
    <View style={[styles.column, style]}>
      <View
        ref={wheelRef}
        {...panResponder.panHandlers}
        style={styles.wheel}
        accessibilityRole="adjustable"
        accessibilityLabel={items[selectedIndex]}
      >
        <View
          style={{
            transform: [
              { translateY: CENTER_SLOT * ITEM_H - offset },
            ],
          }}
        >
          {items.map((label, index) => (
            <Pressable
              key={label}
              onPress={() => tweenTo(index * ITEM_H, 240)}
              style={styles.item}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: index === currentIndex }}
            >
              <Text style={[styles.itemText, itemStyleFor(index)]}>
                {label}
              </Text>
            </Pressable>
          ))}
        </View>
        <LinearGradient
          colors={['rgba(28, 28, 30, 1)', 'rgba(28, 28, 30, 0)']}
          style={[styles.fade, styles.fadeTop]}
          pointerEvents="none"
        />
        <LinearGradient
          colors={['rgba(28, 28, 30, 0)', 'rgba(28, 28, 30, 1)']}
          style={[styles.fade, styles.fadeBottom]}
          pointerEvents="none"
        />
      </View>
    </View>
  );
}

/**
 * iPhone-alarm-style wheel time picker: hour / minute / AM-PM wheels.
 * Props mirror the old horizontal slider: label, value (minutes from
 * midnight), onChange(minutes).
 */
export function TimeWheelFields({ value, onChange }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const hour24 = Math.floor(value / 60);
  const minute = value % 60;
  const isPM = hour24 >= 12;
  const hour12 = ((hour24 + 11) % 12) + 1;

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
        {/* sw183: one continuous selection pill behind all three
            columns (same 40pt / radius-12 bar as TimerPage's
            Timers/Alarm wheels) instead of per-column bands. */}
        <View style={styles.wheelPill} pointerEvents="none" />
        <WheelColumn
          items={HOUR_ITEMS}
          selectedIndex={hour12 - 1}
          onSelectIndex={handleHour}
          style={styles.flexColumn}
        />
        <WheelColumn
          items={MINUTE_ITEMS}
          selectedIndex={clampIndex(Math.round(minute / 5), MINUTE_ITEMS.length)}
          onSelectIndex={handleMinute}
          style={styles.flexColumn}
        />
        <WheelColumn
          items={PERIOD_ITEMS}
          selectedIndex={isPM ? 1 : 0}
          onSelectIndex={handlePeriod}
          style={styles.periodColumn}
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
  flexColumn: {
    flex: 1,
  },
  periodColumn: {
    width: 62,
  },
  column: {
    overflow: 'hidden',
  },
  wheel: {
    height: WHEEL_H,
    overflow: 'hidden',
    // Keep vertical flicks on the wheel itself instead of letting
    // the surrounding editor ScrollView steal them (web).
    touchAction: 'none',
  },
  // sw183: unified single-pill centre bar — spans the whole
  // wheels row (TimerPage wheelPill/alarmWheelPill geometry:
  // 40pt tall, radius 12, centred on the middle row; the
  // spacing.xs term offsets the row's paddingVertical).
  wheelPill: {
    position: 'absolute',
    left: 6,
    right: 6,
    top: spacing.xs + (WHEEL_H - 40) / 2,
    height: 40,
    borderRadius: 12,
    backgroundColor: isLight ? '#E7E7EC' : '#2C2C2E',
  },
  item: {
    height: ITEM_H,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.text,
  },
  itemTextCenter: {
    fontSize: 17,
    fontWeight: '800',
    color: '#FFFFFF',
    opacity: 1,
    transform: [{ scale: 1.08 }],
  },
  itemTextNear: {
    opacity: 0.5,
  },
  itemTextFar: {
    opacity: 0.26,
  },
  itemTextGhost: {
    opacity: 0.12,
  },
  fade: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: ITEM_H * 2,
  },
  fadeTop: {
    top: 0,
  },
  fadeBottom: {
    bottom: 0,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
