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
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { palette, paletteLight, useTheme } from '../theme';
import { setPageDragLocked } from '../utils/pageDragLock';

/**
 * The Timer page (third top-level pill, beside Schedule/Tasks),
 * laid out after the iOS Clock app: a centred heading with an
 * Edit pill up top, big-time rows with a label underneath and a
 * toggle on the right, and a solid floating bottom pill pinned to
 * the bottom of the screen switching between Timers / Stopwatch /
 * Alarms (in that left-to-right order). The selected segment of
 * the bottom pill is dark blue for every option, like the top
 * Schedule/Tasks/Timer toggle's blue pill. The blue + FAB from
 * the other pages is hidden while this page is active (App).
 *
 * The Timers option is intentionally blank (its UI was removed);
 * Alarms is fully intact - and rings: switching an alarm on
 * schedules a real iOS local notification (weekly when the label
 * says "Every <weekday>", otherwise the next occurrence) with the
 * default sound, persisted across relaunches. iOS has no API for
 * reading Focus/Do Not Disturb state, so banner/sound suppression
 * follows the system's own Focus rules (shown/sounded normally
 * when Focus is off; Focus may silence banners per its settings).
 */

const SUBTABS = [
  { id: 'timers', label: 'Timers', icon: 'timer-outline' },
  { id: 'stopwatch', label: 'Stopwatch', icon: 'stopwatch-outline' },
  { id: 'alarms', label: 'Alarms', icon: 'alarm-outline' },
];
const DEFAULT_TAB_INDEX = SUBTABS.findIndex((t) => t.id === 'alarms');

const ALARMS_STORAGE_KEY = '@ischedule/timerAlarms/v1';

const INITIAL_ALARMS = [
  { id: 1, hour: 5, minute: 35, period: 'AM', label: 'Alarm', on: false, notifId: null },
  { id: 2, hour: 5, minute: 45, period: 'AM', label: 'WAKE X2', on: false, notifId: null },
  { id: 3, hour: 6, minute: 20, period: 'AM', label: 'get rdy go out • Every Monday', on: false, notifId: null },
  { id: 4, hour: 6, minute: 30, period: 'AM', label: 'Every Thursday', on: false, notifId: null },
  { id: 5, hour: 6, minute: 45, period: 'AM', label: 'wake • Every Thursday', on: false, notifId: null },
  { id: 6, hour: 7, minute: 0, period: 'AM', label: 'bathe get rdy go out', on: false, notifId: null },
  { id: 7, hour: 7, minute: 25, period: 'AM', label: 'out', on: false, notifId: null },
];

const RED = '#FF453A';
const GREEN = '#30D158';

// Foreground presentation: banner + sound when the app is open.
// (Guarded: the web stub may not support a handler.)
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  // Notifications unavailable on this platform; scheduling below
  // is likewise best-effort.
}

const WEEKDAY_BY_LABEL = {
  Sunday: 1,
  Monday: 2,
  Tuesday: 3,
  Wednesday: 4,
  Thursday: 5,
  Friday: 6,
  Saturday: 7,
};

function triggerForAlarm(alarm) {
  const hour24 = alarm.period === 'PM' ? (alarm.hour % 12) + 12 : alarm.hour % 12;
  const match = /Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)/.exec(
    alarm.label || '',
  );
  if (match) {
    return {
      type: 'weekly',
      weekday: WEEKDAY_BY_LABEL[match[1]],
      hour: hour24,
      minute: alarm.minute,
      channelId: 'alarms',
    };
  }
  const next = new Date();
  next.setHours(hour24, alarm.minute, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  return { type: 'date', date: next, channelId: 'alarms' };
}

async function scheduleAlarm(alarm) {
  try {
    const existing = await Notifications.getPermissionsAsync();
    const status = existing.granted ? existing : await Notifications.requestPermissionsAsync();
    if (!status.granted) return null;
    try {
      await Notifications.setNotificationChannelAsync('alarms', {
        name: 'Alarms',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 250, 250, 250],
        enableVibrate: true,
      });
    } catch (e) {
      // Android-only; harmless on iOS.
    }
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: alarm.label || 'Alarm',
        body: `${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period} alarm`,
        sound: true,
        data: { alarmId: alarm.id },
      },
      trigger: triggerForAlarm(alarm),
    });
  } catch (e) {
    return null;
  }
}

async function cancelAlarm(alarm) {
  if (!alarm.notifId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(alarm.notifId);
  } catch (e) {
    // Already fired or gone; nothing to cancel.
  }
}

function formatStopwatch(ms) {
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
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
  const [tabIndex, setTabIndex] = useState(DEFAULT_TAB_INDEX);
  const [editing, setEditing] = useState(false);
  const [alarms, setAlarms] = useState(INITIAL_ALARMS);
  const [alarmsLoaded, setAlarmsLoaded] = useState(false);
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
  const progress = useRef(new Animated.Value(DEFAULT_TAB_INDEX)).current;
  const squash = useRef(new Animated.Value(0)).current;
  const progressValueRef = useRef(DEFAULT_TAB_INDEX);
  const dragStartProgressRef = useRef(0);
  const tapStartXRef = useRef(null);
  const tapMaxDxRef = useRef(0);
  const squashHeldRef = useRef(false);
  const segmentWidth = Math.max(0, (barWidth - 8) / SUBTABS.length);
  const pillTranslateX = progress.interpolate({
    inputRange: SUBTABS.map((_, i) => i),
    outputRange: SUBTABS.map((_, i) => i * segmentWidth),
  });
  const pillScaleX = squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.94, 1, 1.12] });
  const pillScaleY = squash.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.06, 1, 0.87] });

  const pulseSquash = () => {
    squash.stopAnimation();
    squashHeldRef.current = false;
    Animated.sequence([
      Animated.timing(squash, { toValue: 1, duration: 110, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(squash, { toValue: -0.5, duration: 130, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(squash, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  };

  useEffect(() => () => setPageDragLocked(false), []);

  useEffect(() => {
    const listenerId = progress.addListener(({ value: nextValue }) => {
      progressValueRef.current = nextValue;
    });
    return () => progress.removeListener(listenerId);
  }, [progress]);

  // Same motion as the top Schedule/Tasks/Timer toggle: eased
  // slide plus squash-and-stretch pulse whenever the tab changes.
  useEffect(() => {
    Animated.timing(progress, {
      toValue: tabIndex,
      duration: 300,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: true,
    }).start();
    pulseSquash();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progress, squash, tabIndex]);

  const tab = SUBTABS[tabIndex];

  // Restore persisted alarms once, then persist every change.
  // Switched-on alarms are (re)scheduled on load so their
  // notifications survive relaunches and missed triggers.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(ALARMS_STORAGE_KEY);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const restored = parsed.map((a) => ({ ...a, notifId: a.notifId ?? null }));
            setAlarms(restored);
            for (const alarm of restored) {
              if (!alarm.on) continue;
              await cancelAlarm(alarm);
              const notifId = await scheduleAlarm(alarm);
              if (notifId && !cancelled) {
                setAlarms((prev) =>
                  prev.map((a) => (a.id === alarm.id ? { ...a, notifId } : a)),
                );
              }
            }
          }
        }
      } catch (e) {
        // Storage unavailable; keep the seeded alarms.
      }
      if (!cancelled) setAlarmsLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!alarmsLoaded) return;
    AsyncStorage.setItem(ALARMS_STORAGE_KEY, JSON.stringify(alarms)).catch(() => {});
  }, [alarms, alarmsLoaded]);

  const toggleAlarm = async (alarm) => {
    if (alarm.on) {
      await cancelAlarm(alarm);
      setAlarms((prev) =>
        prev.map((a) => (a.id === alarm.id ? { ...a, on: false, notifId: null } : a)),
      );
      return;
    }
    // Schedule first so the state we persist carries the id.
    const notifId = await scheduleAlarm(alarm);
    setAlarms((prev) =>
      prev.map((a) => (a.id === alarm.id ? { ...a, on: true, notifId } : a)),
    );
  };

  // Stopwatch ticker.
  useEffect(() => {
    if (!swRunning) return undefined;
    const id = setInterval(() => setSwElapsed(Date.now() - swStartRef.current), 33);
    return () => clearInterval(id);
  }, [swRunning]);

  const selectTab = (index) => {
    setTabIndex(index);
    setEditing(false);
  };

  const settleBottomPill = () => {
    const targetIndex = Math.max(
      0,
      Math.min(SUBTABS.length - 1, Math.round(progressValueRef.current)),
    );
    Animated.timing(progress, {
      toValue: targetIndex,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    pulseSquash();
    selectTab(targetIndex);
  };

  // A tap that drifted just past the drag threshold loses its
  // press when this PanResponder claims the touch, so fall back
  // to selecting whichever segment the touch started on. Also
  // releases the page-drag lock taken on pill touch-start.
  const handleBottomPillRelease = () => {
    setPageDragLocked(false);
    const tappedX = tapStartXRef.current;
    if (tapMaxDxRef.current < 10 && tappedX != null && segmentWidth > 0) {
      const targetIndex = Math.max(
        0,
        Math.min(
          SUBTABS.length - 1,
          Math.floor((tappedX - 4) / segmentWidth),
        ),
      );
      progress.stopAnimation();
      selectTab(targetIndex);
      pulseSquash();
      return;
    }
    settleBottomPill();
  };

  // Hold-and-drag the bottom pill exactly like the top toggle:
  // the segment follows the finger (squashed while held) and
  // snaps to the nearest tab on release.
  const bottomPillPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => {
          setPageDragLocked(true);
          return false;
        },
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderGrant: (event) => {
          tapStartXRef.current = event?.nativeEvent?.locationX ?? null;
          tapMaxDxRef.current = 0;
          setPageDragLocked(true);
          progress.stopAnimation();
          dragStartProgressRef.current = progressValueRef.current;
          squash.stopAnimation();
          squashHeldRef.current = true;
          Animated.timing(squash, {
            toValue: 1,
            duration: 110,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start();
        },
        onPanResponderMove: (_event, gestureState) => {
          tapMaxDxRef.current = Math.max(
            tapMaxDxRef.current,
            Math.abs(gestureState.dx),
          );
          if (segmentWidth <= 0) return;
          const next = Math.max(
            0,
            Math.min(
              SUBTABS.length - 1,
              dragStartProgressRef.current + gestureState.dx / segmentWidth,
            ),
          );
          progress.setValue(next);
          if (squashHeldRef.current) {
            squash.stopAnimation();
            squashHeldRef.current = false;
          }
          const travel = Math.min(1, Math.abs(gestureState.dx) / segmentWidth);
          squash.setValue(0.7 + travel * 0.3);
        },
        onPanResponderRelease: handleBottomPillRelease,
        onPanResponderTerminate: handleBottomPillRelease,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [progress, segmentWidth],
  );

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

  const renderAlarms = () => (
    <View>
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
              onPress={() => toggleAlarm(alarm)}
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

  const showEdit = tab.id === 'alarms';

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerSide}>
          {showEdit ? (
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
        {tab.id !== 'alarms' ? <Text style={styles.heading}>{tab.label}</Text> : null}
        <View style={[styles.headerSide, styles.headerSideRight]} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
      >
        {tab.id === 'alarms' ? renderAlarms() : null}
        {tab.id === 'stopwatch' ? renderStopwatch() : null}
        {/* Timers: UI intentionally removed (blank tab). */}
      </ScrollView>

      <View
        {...bottomPillPanResponder.panHandlers}
        style={[styles.tabBar, { bottom: insets.bottom + 10 }]}
        onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
        onTouchStartCapture={() => setPageDragLocked(true)}
        onTouchEnd={() => setPageDragLocked(false)}
        onTouchCancel={() => setPageDragLocked(false)}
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
              <Ionicons name={option.icon} size={24} color={selected ? palette.accentText : palette.textDim} />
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
    fontWeight: '500',
    color: '#8E8E93',
  },
  bigTimeOn: {
    color: palette.text,
  },
  period: {
    fontSize: 26,
    fontWeight: '600',
    color: '#8E8E93',
    marginLeft: 5,
  },
  rowLabel: {
    fontSize: 16,
    color: palette.textDim,
    marginTop: 1,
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
    fontWeight: '500',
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
    fontWeight: '500',
    color: palette.text,
    fontVariant: ['tabular-nums'],
  },
  // Floating bottom pill pinned to the bottom of the screen
  // (solid, like the Schedule/Tasks toggle - never transparent)
  // with a sliding selected segment in its original colour;
  // the selected icon + label use the brighter accent colour.
  tabBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 10,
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
    color: palette.accentText,
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
