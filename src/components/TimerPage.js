import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { palette, paletteLight, useTheme } from '../theme';

/**
 * The Timer page (third top-level pill, beside Schedule/Tasks),
 * laid out after the iOS Clock app: a centred heading with Edit
 * and + pills up top, big-time rows with a label underneath and a
 * toggle on the right, and a floating bottom pill switching
 * between World Clock / Alarms / Stopwatch / Timers. The bottom
 * pill is solid (like the Schedule/Tasks toggle, never
 * transparent) with the same slide + squash animation. The blue
 * + FAB from the other pages is hidden while this page is active
 * (handled in App).
 */

const SUBTABS = [
  { id: 'world', label: 'World Clock', icon: 'globe-outline' },
  { id: 'alarms', label: 'Alarms', icon: 'alarm-outline' },
  { id: 'stopwatch', label: 'Stopwatch', icon: 'stopwatch-outline' },
  { id: 'timers', label: 'Timers', icon: 'timer-outline' },
];

const INITIAL_ALARMS = [
  { id: 1, hour: 5, minute: 35, period: 'AM', label: 'Alarm', on: false },
  { id: 2, hour: 5, minute: 45, period: 'AM', label: 'WAKE X2', on: false },
  { id: 3, hour: 6, minute: 20, period: 'AM', label: 'get rdy go out • Every Monday', on: false },
  { id: 4, hour: 6, minute: 30, period: 'AM', label: 'Every Thursday', on: false },
  { id: 5, hour: 6, minute: 45, period: 'AM', label: 'wake • Every Thursday', on: false },
  { id: 6, hour: 7, minute: 0, period: 'AM', label: 'bathe get rdy go out', on: false },
  { id: 7, hour: 7, minute: 25, period: 'AM', label: 'out', on: false },
];

const INITIAL_TIMERS = [
  { id: 1, label: 'When timer ends', totalSec: 300, remainingSec: 300, running: false },
  { id: 2, label: 'Tea', totalSec: 180, remainingSec: 180, running: false },
];

const INITIAL_CITIES = [
  { city: 'Singapore', tz: 'Asia/Singapore' },
  { city: 'Tokyo', tz: 'Asia/Tokyo' },
  { city: 'London', tz: 'Europe/London' },
  { city: 'New York', tz: 'America/New_York' },
  { city: 'Los Angeles', tz: 'America/Los_Angeles' },
  { city: 'Sydney', tz: 'Australia/Sydney' },
];
const ORANGE = '#FF9500';
const GREEN = '#30D158';
const RED = '#FF453A';

function formatCountdown(totalSec) {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatStopwatch(ms) {
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function zoneParts(tz, date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  let offset = '';
  try {
    const withOffset = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'shortOffset',
    }).formatToParts(date);
    offset = withOffset.find((p) => p.type === 'timeZoneName')?.value || '';
  } catch (e) {
    offset = '';
  }
  const dayLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(date);
  return { hour: get('hour'), minute: get('minute'), period: get('dayPeriod'), offset, dayLabel };
}

function SwipeableRow({ rowId, isLast, styles, onReveal, onHide, children }) {
  const revealTimerRef = useRef(null);
  useEffect(
    () => () => {
      if (revealTimerRef.current) clearTimeout(revealTimerRef.current);
    },
    [],
  );
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_event, gesture) => {
          if (gesture.dx < -28) {
            // Swiped left and still holding: the red delete circle
            // pops out after a 0.2s delay (releasing earlier cancels).
            if (!revealTimerRef.current) {
              revealTimerRef.current = setTimeout(() => {
                revealTimerRef.current = null;
                onReveal(rowId);
              }, 200);
            }
          } else if (gesture.dx > 28) {
            if (revealTimerRef.current) {
              clearTimeout(revealTimerRef.current);
              revealTimerRef.current = null;
            }
            onHide(rowId);
          }
        },
        onPanResponderRelease: () => {
          if (revealTimerRef.current) {
            clearTimeout(revealTimerRef.current);
            revealTimerRef.current = null;
          }
        },
        onPanResponderTerminate: () => {
          if (revealTimerRef.current) {
            clearTimeout(revealTimerRef.current);
            revealTimerRef.current = null;
          }
        },
      }),
    [onHide, onReveal, rowId],
  );
  return (
    <View {...panResponder.panHandlers} style={[styles.row, isLast && styles.rowLast]}>
      {children}
    </View>
  );
}

function SwitchToggle({ on, onPress, accessibilityLabel, styles }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      style={[styles.switchTrack, on && styles.switchTrackOn]}
    >
      <View style={[styles.switchThumb, on && styles.switchThumbOn]} />
    </Pressable>
  );
}

export default function TimerPage() {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const [tabIndex, setTabIndex] = useState(3); // Timers first
  const [editing, setEditing] = useState(false);
  const [alarms, setAlarms] = useState(INITIAL_ALARMS);
  const [timers, setTimers] = useState(INITIAL_TIMERS);
  const [cities, setCities] = useState(INITIAL_CITIES);
  const [now, setNow] = useState(() => new Date());
  const [swipeDeleteId, setSwipeDeleteId] = useState(null);
  const revealSwipeDelete = useCallback((id) => setSwipeDeleteId(id), []);
  const hideSwipeDelete = useCallback(
    (id) => setSwipeDeleteId((prev) => (prev === id ? null : prev)),
    [],
  );

  // Stopwatch state (refs keep the interval math exact).
  const [swRunning, setSwRunning] = useState(false);
  const [swElapsed, setSwElapsed] = useState(0);
  const [swLaps, setSwLaps] = useState([]);
  const swStartRef = useRef(0);
  const swAccumRef = useRef(0);
  const swLastLapRef = useRef(0);

  // Bottom pill slide + squash (same motion as the top toggle).
  const [barWidth, setBarWidth] = useState(0);
  const progress = useRef(new Animated.Value(3)).current;
  const squash = useRef(new Animated.Value(0)).current;
  const segmentWidth = Math.max(0, (barWidth - 8) / SUBTABS.length);
  const pillTranslateX = progress.interpolate({
    inputRange: SUBTABS.map((_, i) => i),
    outputRange: SUBTABS.map((_, i) => i * segmentWidth),
  });
  const pillScaleX = squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.94, 1, 1.1] });
  const pillScaleY = squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.05, 1, 0.9] });

  const pulseSquash = () => {
    squash.stopAnimation();
    Animated.sequence([
      Animated.timing(squash, { toValue: 1, duration: 110, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(squash, { toValue: -0.5, duration: 130, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(squash, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  };

  const tab = SUBTABS[tabIndex];
  const anyTimerRunning = timers.some((t) => t.running);

  // One-second tick for the world clock and running countdowns.
  useEffect(() => {
    const needed = tab.id === 'world' || anyTimerRunning;
    if (!needed) return undefined;
    const id = setInterval(() => {
      setNow(new Date());
      setTimers((prev) =>
        prev.map((t) => {
          if (!t.running) return t;
          const remainingSec = Math.max(0, t.remainingSec - 1);
          return { ...t, remainingSec, running: remainingSec > 0 };
        }),
      );
    }, 1000);
    return () => clearInterval(id);
  }, [tab.id, anyTimerRunning]);

  // Stopwatch ticker.
  useEffect(() => {
    if (!swRunning) return undefined;
    const id = setInterval(() => setSwElapsed(Date.now() - swStartRef.current), 33);
    return () => clearInterval(id);
  }, [swRunning]);

  const selectTab = (index) => {
    setTabIndex(index);
    setEditing(false);
    Animated.timing(progress, {
      toValue: index,
      duration: 300,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start();
    pulseSquash();
  };

  const toggleStopwatch = () => {
    if (swRunning) {
      swAccumRef.current = Date.now() - swStartRef.current;
      setSwRunning(false);
    } else {
      swStartRef.current = Date.now() - swAccumRef.current;
      setSwRunning(true);
    }
  };

  const pressStopwatchLeft = () => {
    if (swRunning) {
      const lapMs = swElapsed - swLastLapRef.current;
      swLastLapRef.current = swElapsed;
      setSwLaps((prev) => [...prev, { id: prev.length + 1, ms: lapMs }]);
    } else {
      swAccumRef.current = 0;
      swLastLapRef.current = 0;
      setSwElapsed(0);
      setSwLaps([]);
    }
  };

  const renderDeleteButton = (onDelete, label) => (
    <Pressable
      onPress={onDelete}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={styles.deleteButton}
    >
      <Ionicons name="remove" size={15} color="#FFFFFF" />
    </Pressable>
  );

  const renderWorld = () => (
    <View>
      {cities.map((entry, index) => {
        const p = zoneParts(entry.tz, now);
        return (
          <SwipeableRow
            key={entry.city}
            rowId={`world-${entry.city}`}
            isLast={index === cities.length - 1}
            styles={styles}
            onReveal={revealSwipeDelete}
            onHide={hideSwipeDelete}
          >
            {editing ? renderDeleteButton(() => setCities((prev) => prev.filter((c) => c.city !== entry.city)), `Delete ${entry.city}`) : null}
            <View style={styles.rowMain}>
              <View style={styles.timeRow}>
                <Text style={[styles.bigTime, styles.bigTimeOn]}>{p.hour}:{p.minute}</Text>
                <Text style={[styles.period, styles.bigTimeOn]}>{p.period}</Text>
              </View>
              <Text style={styles.rowLabel} numberOfLines={1}>
                {entry.city} • Today, {p.dayLabel}
              </Text>
            </View>
            {swipeDeleteId === `world-${entry.city}` ? (
              <Pressable
                onPress={() => setCities((prev) => prev.filter((c) => c.city !== entry.city))}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Delete ${entry.city}`}
                style={styles.swipeDeleteButton}
              >
                <Ionicons name="remove" size={18} color="#FFFFFF" />
              </Pressable>
            ) : (
              <Text style={styles.offsetText}>{p.offset}</Text>
            )}
          </SwipeableRow>
        );
      })}
    </View>
  );

  const renderAlarms = () => (
    <View>
      <Text style={styles.sectionTitle}>Other</Text>
      {alarms.map((alarm, index) => (
        <SwipeableRow
          key={alarm.id}
          rowId={`alarm-${alarm.id}`}
          isLast={index === alarms.length - 1}
          styles={styles}
          onReveal={revealSwipeDelete}
          onHide={hideSwipeDelete}
        >
          {editing ? renderDeleteButton(() => setAlarms((prev) => prev.filter((a) => a.id !== alarm.id)), `Delete alarm ${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period}`) : null}
          <View style={styles.rowMain}>
            <View style={styles.timeRow}>
              <Text style={[styles.bigTime, alarm.on && styles.bigTimeOn]}>
                {alarm.hour}:{String(alarm.minute).padStart(2, '0')}
              </Text>
              <Text style={[styles.period, alarm.on && styles.bigTimeOn]}>{alarm.period}</Text>
            </View>
            <Text style={styles.rowLabel} numberOfLines={1}>{alarm.label}</Text>
          </View>
          {swipeDeleteId === `alarm-${alarm.id}` ? (
            <Pressable
              onPress={() => setAlarms((prev) => prev.filter((a) => a.id !== alarm.id))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Delete alarm ${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period}`}
              style={styles.swipeDeleteButton}
            >
              <Ionicons name="remove" size={18} color="#FFFFFF" />
            </Pressable>
          ) : (
            <SwitchToggle
              styles={styles}
              on={alarm.on}
              accessibilityLabel={`Alarm ${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period}`}
              onPress={() => setAlarms((prev) => prev.map((a) => (a.id === alarm.id ? { ...a, on: !a.on } : a)))}
            />
          )}
        </SwipeableRow>
      ))}
    </View>
  );

  const renderTimers = () => (
    <View>
      {timers.map((timer, index) => (
        <SwipeableRow
          key={timer.id}
          rowId={`timer-${timer.id}`}
          isLast={index === timers.length - 1}
          styles={styles}
          onReveal={revealSwipeDelete}
          onHide={hideSwipeDelete}
        >
          {editing ? renderDeleteButton(() => setTimers((prev) => prev.filter((t) => t.id !== timer.id)), `Delete timer ${timer.label}`) : null}
          <View style={styles.rowMain}>
            <Text style={[styles.bigTime, timer.running && styles.bigTimeOn]}>
              {formatCountdown(timer.remainingSec)}
            </Text>
            <Text style={styles.rowLabel} numberOfLines={1}>
              {timer.remainingSec <= 0 ? `${timer.label} • Done` : timer.label}
            </Text>
          </View>
          {swipeDeleteId === `timer-${timer.id}` ? (
            <Pressable
              onPress={() => setTimers((prev) => prev.filter((t) => t.id !== timer.id))}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Delete timer ${timer.label}`}
              style={styles.swipeDeleteButton}
            >
              <Ionicons name="remove" size={18} color="#FFFFFF" />
            </Pressable>
          ) : (
            <SwitchToggle
              styles={styles}
              on={timer.running}
              accessibilityLabel={`${timer.label} timer`}
              onPress={() =>
                setTimers((prev) =>
                  prev.map((t) =>
                    t.id === timer.id
                      ? { ...t, running: !t.running && t.remainingSec > 0, remainingSec: t.remainingSec > 0 ? t.remainingSec : t.totalSec }
                      : t,
                  ),
                )
              }
            />
          )}
        </SwipeableRow>
      ))}
    </View>
  );

  const renderStopwatch = () => (
    <View style={styles.stopwatchWrap}>
      <Text style={styles.stopwatchTime}>{formatStopwatch(swElapsed)}</Text>
      <View style={styles.stopwatchButtons}>
        <Pressable
          onPress={pressStopwatchLeft}
          accessibilityRole="button"
          accessibilityLabel={swRunning ? 'Lap' : 'Reset stopwatch'}
          style={styles.stopwatchLeftButton}
        >
          <Text style={styles.stopwatchLeftText}>{swRunning ? 'Lap' : 'Reset'}</Text>
        </Pressable>
        <Pressable
          onPress={toggleStopwatch}
          accessibilityRole="button"
          accessibilityLabel={swRunning ? 'Stop stopwatch' : 'Start stopwatch'}
          style={[styles.stopwatchRightButton, swRunning ? styles.stopwatchStopButton : styles.stopwatchStartButton]}
        >
          <Text style={[styles.stopwatchRightText, swRunning ? styles.stopwatchStopText : styles.stopwatchStartText]}>
            {swRunning ? 'Stop' : 'Start'}
          </Text>
        </Pressable>
      </View>
      {swLaps.map((lap) => (
        <View key={lap.id} style={styles.lapRow}>
          <Text style={styles.lapLabel}>Lap {lap.id}</Text>
          <Text style={styles.lapTime}>{formatStopwatch(lap.ms)}</Text>
        </View>
      ))}
    </View>
  );

  const isListTab = tab.id !== 'stopwatch';

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerSide}>
          {isListTab ? (
            <Pressable
              onPress={() => setEditing((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={editing ? 'Done editing' : 'Edit'}
              style={styles.editButton}
            >
              <Text style={styles.editButtonText}>{editing ? 'Done' : 'Edit'}</Text>
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.heading}>{tab.label}</Text>
        <View style={[styles.headerSide, styles.headerSideRight]} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {tab.id === 'world' ? renderWorld() : null}
        {tab.id === 'alarms' ? renderAlarms() : null}
        {tab.id === 'stopwatch' ? renderStopwatch() : null}
        {tab.id === 'timers' ? renderTimers() : null}
      </ScrollView>

      <View
        style={[styles.tabBar, { bottom: insets.bottom + 10 }]}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
      >
        {segmentWidth > 0 ? (
          <Animated.View
            style={[
              styles.tabBarPill,
              {
                width: segmentWidth,
                transform: [{ translateX: pillTranslateX }, { scaleX: pillScaleX }, { scaleY: pillScaleY }],
              },
            ]}
          />
        ) : null}
        {SUBTABS.map((option, index) => {
          const selected = index === tabIndex;
          return (
            <Pressable
              key={option.id}
              onPress={() => selectTab(index)}
              accessibilityRole="tab"
              accessibilityLabel={`${option.label} tab`}
              accessibilityState={{ selected }}
              style={styles.tabOption}
            >
              <Ionicons name={option.icon} size={24} color={selected ? ORANGE : palette.textDim} />
              <Text style={[styles.tabLabel, selected ? styles.tabLabelSelected : null]} numberOfLines={1}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  root: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  headerSide: {
    flex: 1,
    alignItems: 'flex-start',
  },
  headerSideRight: {
    alignItems: 'flex-end',
  },
  heading: {
    fontSize: 20,
    fontWeight: '700',
    color: palette.text,
  },
  editButton: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: palette.text,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    // Clearance for the floating bottom pill.
    paddingBottom: 118,
  },
  sectionTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: palette.text,
    marginTop: 16,
    marginBottom: 2,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.separator,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
  },
  bigTime: {
    fontSize: 56,
    fontWeight: '700',
    color: '#8E8E93',
  },
  bigTimeOn: {
    color: palette.text,
  },
  period: {
    fontSize: 26,
    fontWeight: '700',
    color: '#8E8E93',
    marginLeft: 5,
  },
  rowLabel: {
    fontSize: 16,
    color: palette.textDim,
    marginTop: 1,
  },
  offsetText: {
    fontSize: 15,
    color: palette.textFaint,
    marginLeft: 12,
  },
  deleteButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: RED,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  // Red circle revealed by swiping a row left; it sits where the
  // toggle pill was (the toggle hides while it is showing).
  swipeDeleteButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: RED,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  switchTrack: {
    width: 51,
    height: 31,
    borderRadius: 16,
    backgroundColor: '#39393D',
    padding: 2,
    justifyContent: 'center',
    marginLeft: 12,
  },
  switchTrackOn: {
    backgroundColor: GREEN,
  },
  switchThumb: {
    width: 27,
    height: 27,
    borderRadius: 14,
    backgroundColor: '#FFFFFF',
    alignSelf: 'flex-start',
  },
  switchThumbOn: {
    alignSelf: 'flex-end',
  },
  stopwatchWrap: {
    alignItems: 'stretch',
    paddingTop: 48,
  },
  stopwatchTime: {
    fontSize: 72,
    fontWeight: '700',
    color: palette.text,
    textAlign: 'center',
  },
  stopwatchButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    marginTop: 36,
  },
  stopwatchLeftButton: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopwatchLeftText: {
    fontSize: 16,
    color: palette.text,
  },
  stopwatchRightButton: {
    width: 84,
    height: 84,
    borderRadius: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopwatchStartButton: {
    backgroundColor: 'rgba(48, 209, 88, 0.16)',
  },
  stopwatchStopButton: {
    backgroundColor: 'rgba(255, 69, 58, 0.16)',
  },
  stopwatchRightText: {
    fontSize: 16,
  },
  stopwatchStartText: {
    color: GREEN,
  },
  stopwatchStopText: {
    color: RED,
  },
  lapRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    marginTop: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: palette.separator,
  },
  lapLabel: {
    fontSize: 16,
    color: palette.textDim,
  },
  lapTime: {
    fontSize: 16,
    color: palette.text,
    fontVariant: ['tabular-nums'],
  },
  // Floating bottom pill (solid, like the Schedule/Tasks toggle -
  // never transparent) with a sliding selected segment.
  tabBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: 66,
    borderRadius: 33,
    backgroundColor: palette.glassStrong,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    flexDirection: 'row',
    padding: 4,
    overflow: 'hidden',
  },
  tabBarPill: {
    position: 'absolute',
    top: 4,
    bottom: 4,
    left: 4,
    borderRadius: 29,
    backgroundColor: palette === paletteLight ? '#FFFFFF' : '#000000',
  },
  tabOption: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: palette.textDim,
    marginTop: 2,
  },
  tabLabelSelected: {
    color: ORANGE,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
