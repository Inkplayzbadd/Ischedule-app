import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  DeviceEventEmitter,
  Easing,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { LinearGradient } from 'expo-linear-gradient';
import { palette, paletteLight, shadow, useTheme } from '../theme';
import { setPageDragLocked } from '../utils/pageDragLock';
import { placeCursorAtEnd } from '../utils/textInputCursor';
import useKeyboardHeight, { scrollToFocusedInput } from '../hooks/useKeyboardHeight';
import { cancelTimerBridge, getLocalNotificationsPlugin, scheduleRepeatingLocalNotifications, startAlarmChime, startTimerBridge } from '../utils/alarmKit';
import { previewAlarmSound, unlockAlarmAudio } from '../utils/alarmSounds';
import AccentGlossFill, { DangerGlossFill } from './AccentGlossFill';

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
 * The Timers option carries the iOS drum wheel picker (see
 * WheelColumn below) with Label/Sound and Recents;
 * Alarms is fully intact - and rings: switching an alarm on
 * schedules a real iOS local notification (weekly when the label
 * says "Every <weekday>", otherwise the next occurrence) with the
 * default sound, persisted across relaunches. iOS has no API for
 * reading Focus/Do Not Disturb state, so banner/sound suppression
 * follows the system's own Focus rules (shown/sounded normally
 * when Focus is off; Focus may silence banners per its settings).
 */

const SUBTABS = [
  { id: 'stopwatch', label: 'Stopwatch', icon: 'stopwatch-outline' },
  { id: 'timers', label: 'Timers', icon: 'timer-outline' },
  { id: 'alarms', label: 'Alarms', icon: 'alarm-outline' },
];
const DEFAULT_TAB_INDEX = SUBTABS.findIndex((t) => t.id === 'alarms');

export const ALARMS_STORAGE_KEY = '@ischedule/timerAlarms/v1';
// sw181: App emits this (with the new alarm) after a
// Schedule-alarm event save writes it to storage, so TimerPage
// merges it into its live Alarms list immediately.
export const SCHEDULE_ALARM_ADDED_EVENT = 'ischedule:scheduleAlarmAdded';
const ALARM_SOUNDS = ['None', 'Radar', 'Alerts', 'Timeless', 'iPhone Round N Round'];
const SNOOZE_OPTIONS = [5, 10, 15, 20];
const WEEKDAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// Snap any saved snooze duration (older versions offered 14 etc.)
// to the nearest current option.
function snapSnoozeMinutes(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SNOOZE_OPTIONS[0];
  return SNOOZE_OPTIONS.reduce(
    (best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best),
    SNOOZE_OPTIONS[0],
  );
}

// Fresh installs start with a single 6:00 AM alarm.
const INITIAL_ALARMS = [
  { id: 1, hour: 6, minute: 0, period: 'AM', label: 'Alarm', on: false, notifId: null },
];

// The original seven seeded defaults, kept only so the loader can
// recognise (and replace) installs that still carry them
// untouched. Anything the user has renamed, retimed, switched
// on, added or deleted won't match exactly and is left alone.
const LEGACY_DEFAULT_ALARMS = [
  { id: 1, hour: 5, minute: 35, period: 'AM', label: 'Alarm', on: false, notifId: null },
  { id: 2, hour: 5, minute: 45, period: 'AM', label: 'WAKE X2', on: false, notifId: null },
  { id: 3, hour: 6, minute: 20, period: 'AM', label: 'get rdy go out • Every Monday', on: false, notifId: null },
  { id: 4, hour: 6, minute: 30, period: 'AM', label: 'Every Thursday', on: false, notifId: null },
  { id: 5, hour: 6, minute: 45, period: 'AM', label: 'wake • Every Thursday', on: false, notifId: null },
  { id: 6, hour: 7, minute: 0, period: 'AM', label: 'bathe get rdy go out', on: false, notifId: null },
  { id: 7, hour: 7, minute: 25, period: 'AM', label: 'out', on: false, notifId: null },
];

function isUntouchedLegacySeed(list) {
  return (
    Array.isArray(list) &&
    list.length === LEGACY_DEFAULT_ALARMS.length &&
    list.every((a, i) => {
      const d = LEGACY_DEFAULT_ALARMS[i];
      return (
        a.hour === d.hour &&
        a.minute === d.minute &&
        a.period === d.period &&
        a.label === d.label &&
        !a.on
      );
    })
  );
}

const RED = '#FF453A';
const GREEN = '#30D158';
const ORANGE = '#FF9F0A';

// Foreground presentation: AppShell pops its own alarm banner
// (time + label, restart/dismiss buttons) when an alarm fires
// while the app is open, so the system banner is suppressed here
// to avoid a duplicate — but the default sound still plays.
// (Guarded: the web stub may not support a handler.)
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldShowAlert: false,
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

// Repeat days (index 0 = Sunday .. 6 = Saturday). Legacy alarms
// encoded a single weekly repeat in their label text
// ("... • Every Monday"); newer alarms carry repeatDays directly.
function derivedRepeatFromLabel(label) {
  const text = String(label || '');
  const days = [false, false, false, false, false, false, false];
  if (/Every day/i.test(text)) return days.fill(true);
  const every = /Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)/i.exec(text);
  if (every) {
    const idx = WEEKDAY_FULL.findIndex((d) => d.toLowerCase() === every[1].toLowerCase());
    if (idx >= 0) days[idx] = true;
    return days;
  }
  if (/Weekdays/i.test(text)) [1, 2, 3, 4, 5].forEach((i) => { days[i] = true; });
  else if (/Weekends/i.test(text)) { days[0] = true; days[6] = true; }
  return days;
}

function baseLabelFromLabel(label) {
  const text = String(label || '').trim();
  if (/^Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)$/i.test(text)) return '';
  return text
    .replace(/\s*•\s*(Every day|Weekdays|Weekends|Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday))\s*$/i, '')
    .trim();
}

function repeatSummary(days) {
  if (!Array.isArray(days) || !days.some(Boolean)) return 'Never';
  if (days.every(Boolean)) return 'Every day';
  const isWeekdays = days[1] && days[2] && days[3] && days[4] && days[5] && !days[0] && !days[6];
  if (isWeekdays) return 'Weekdays';
  if (days[0] && days[6] && days.filter(Boolean).length === 2) return 'Weekends';
  const selected = days.map((d, i) => (d ? WEEKDAY_FULL[i] : null)).filter(Boolean);
  return selected.length === 1
    ? `Every ${selected[0]}`
    : selected.map((n) => n.slice(0, 3)).join(', ');
}

function buildAlarmLabel(baseLabel, days) {
  const base = String(baseLabel || '').trim() || 'Alarm';
  if (!Array.isArray(days) || !days.some(Boolean)) return base;
  if (days.every(Boolean)) return `${base} • Every day`;
  const isWeekdays = days[1] && days[2] && days[3] && days[4] && days[5] && !days[0] && !days[6];
  if (isWeekdays) return `${base} • Weekdays`;
  if (days[0] && days[6] && days.filter(Boolean).length === 2) return `${base} • Weekends`;
  const selected = days.map((d, i) => (d ? WEEKDAY_FULL[i] : null)).filter(Boolean);
  return selected.length === 1
    ? `${base} • Every ${selected[0]}`
    : `${base} • ${selected.map((n) => n.slice(0, 3)).join(', ')}`;
}

function alarmTriggerSpecs(alarm) {
  const hour24 = alarm.period === 'PM' ? (alarm.hour % 12) + 12 : alarm.hour % 12;
  const days = Array.isArray(alarm.repeatDays) && alarm.repeatDays.length === 7
    ? alarm.repeatDays
    : derivedRepeatFromLabel(alarm.label);
  if (days.some(Boolean)) {
    return days
      .map((selected, index) =>
        selected
          ? { type: 'weekly', weekday: index + 1, hour: hour24, minute: alarm.minute, channelId: 'alarms' }
          : null,
      )
      .filter(Boolean);
  }
  // sw181: schedule alarms fire once on their event date, not at
  // the next daily occurrence. Past event dates never trigger.
  if (alarm.eventDate) {
    const [y, m, d] = String(alarm.eventDate).split('-').map(Number);
    if (y && m && d) {
      const exact = new Date(y, m - 1, d, hour24, alarm.minute || 0, 0, 0);
      return exact.getTime() > Date.now()
        ? [{ type: 'date', date: exact, channelId: 'alarms' }]
        : [];
    }
  }
  const next = new Date();
  next.setHours(hour24, alarm.minute, 0, 0);
  if (next.getTime() <= Date.now()) next.setDate(next.getDate() + 1);
  return [{ type: 'date', date: next, channelId: 'alarms' }];
}

// Seconds from now until this alarm's next occurrence, honouring
// repeatDays (index 0 = Sunday, matching derivedRepeatFromLabel).
// Used for one-time alarms; repeat-day alarms use native weekly
// repeating schedules instead (see scheduleAlarm).
function secondsUntilAlarm(alarm) {
  const hour24 = alarm.period === 'PM' ? (alarm.hour % 12) + 12 : alarm.hour % 12;
  const days = Array.isArray(alarm.repeatDays) && alarm.repeatDays.length === 7
    ? alarm.repeatDays
    : derivedRepeatFromLabel(alarm.label);
  // sw181: schedule alarms count down to their exact event
  // date/time (0 once passed, so nothing schedules in the past).
  if (!days.some(Boolean) && alarm.eventDate) {
    const [y, m, d] = String(alarm.eventDate).split('-').map(Number);
    if (y && m && d) {
      const exact = new Date(y, m - 1, d, hour24, alarm.minute || 0, 0, 0);
      const diff = exact.getTime() - Date.now();
      return diff > 0 ? Math.max(1, Math.round(diff / 1000)) : 0;
    }
  }
  const now = new Date();
  for (let add = 0; add < 8; add++) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + add);
    if (days.some(Boolean) && !days[candidate.getDay()]) continue;
    candidate.setHours(hour24, alarm.minute, 0, 0);
    if (candidate.getTime() > now.getTime()) {
      return Math.max(1, Math.round((candidate.getTime() - now.getTime()) / 1000));
    }
  }
  return 86400;
}

async function scheduleAlarm(alarm) {
  try {
    // Capacitor shell: standard local notifications own alarms.
    // Convert the target time to total seconds from now and
    // schedule; no expo-notifications fallback when present.
    if (getLocalNotificationsPlugin()) {
      const days =
        Array.isArray(alarm.repeatDays) && alarm.repeatDays.length === 7
          ? alarm.repeatDays
          : derivedRepeatFromLabel(alarm.label);
      const body = `${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period} alarm`;
      // Tap payload: tapping this notification in the app when
      // it fires opens straight to the alarm (see App.js tap
      // routing), mirroring the expo path's data.
      const alarmExtra = {
        kind: 'alarm',
        alarmId: alarm.id,
        hour: alarm.hour,
        minute: alarm.minute,
        period: alarm.period,
        label: alarm.label || 'Alarm',
        snoozeMinutes: snapSnoozeMinutes(alarm.snoozeMinutes),
        snoozeOn: alarm.snoozeOn !== false,
        soundName: ALARM_SOUNDS[alarm.soundIdx || 0] || 'None',
      };
      if (days.some(Boolean)) {
        // Repeat-day alarms: one native weekly repeating
        // notification per selected weekday (plugin weekday:
        // 1 = Sunday .. 7 = Saturday). Rings every week until
        // cancelled - a one-shot would die after the first ring.
        const hour24 = alarm.period === 'PM' ? (alarm.hour % 12) + 12 : alarm.hour % 12;
        const res = await scheduleRepeatingLocalNotifications({
          key: `alarm-${alarm.id}`,
          title: alarm.label || 'Alarm',
          body,
          extra: alarmExtra,
          specs: days
            .map((selected, i) => (selected ? { weekday: i + 1, hour: hour24, minute: alarm.minute } : null))
            .filter(Boolean),
          fallbackSeconds: secondsUntilAlarm(alarm),
        });
        return {
          ids: Array.isArray(res?.ids) ? res.ids : [],
          alarmKitId: res?.key || res || 'capacitor-failed',
        };
      }
      // sw181: a schedule alarm whose event date/time has
      // passed must never arm a burst for "now".
      if (alarm.eventDate && secondsUntilAlarm(alarm) <= 0) {
        return { ids: [], alarmKitId: null };
      }
      const res = await startTimerBridge({
        seconds: secondsUntilAlarm(alarm),
        label: alarm.label || 'Alarm',
        body,
        extra: alarmExtra,
        key: `alarm-${alarm.id}`,
      });
      return {
        ids: Array.isArray(res?.ids) ? res.ids : [],
        alarmKitId: res?.key || res || 'capacitor-failed',
      };
    }
    const existing = await Notifications.getPermissionsAsync();
    const status = existing.granted ? existing : await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
    if (!status.granted) return { ids: [], alarmKitId: null };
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
    const ids = [];
    for (const trigger of alarmTriggerSpecs(alarm)) {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title: alarm.label || 'Alarm',
          body: `${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period} alarm`,
          sound: true,
          categoryId: 'alarm',
          data: {
            kind: 'alarm',
            alarmId: alarm.id,
            hour: alarm.hour,
            minute: alarm.minute,
            period: alarm.period,
            label: alarm.label || 'Alarm',
            snoozeMinutes: snapSnoozeMinutes(alarm.snoozeMinutes),
            snoozeOn: alarm.snoozeOn !== false,
          },
        },
        trigger,
      });
      if (id) ids.push(id);
    }
    return { ids, alarmKitId: alarm.alarmKitId ?? null };
  } catch (e) {
    return { ids: [], alarmKitId: null };
  }
}

async function cancelAlarm(alarm) {
  // Capacitor shell: stopping/deleting an alarm cancels its
  // scheduled local notification (same exclusivity as timers).
  if (getLocalNotificationsPlugin()) {
    // Stored burst ids (persisted on the alarm) plus the stable
    // key's derived set clears the whole burst/series.
    await cancelTimerBridge({
      key: `alarm-${alarm.id}`,
      ids: [alarm.notifId, ...(Array.isArray(alarm.notifIds) ? alarm.notifIds : [])].filter(Boolean),
    });
    return;
  }
  const ids = [alarm.notifId, ...(Array.isArray(alarm.notifIds) ? alarm.notifIds : [])].filter(Boolean);
  for (const id of [...new Set(ids)]) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch (e) {
      // Already fired or gone; nothing to cancel.
    }
  }
}


// Notification body (sw144): "[D MMM] [titles that day]" with
// no year, e.g. "31 Dec Study Math". Matches events by local
// YYYY-MM-DD (same field eventsOn uses). Falls back to the
// timer/alarm label, else "No events planned".
function formatEndNotificationBody(fireDateMs, eventsList, labelText) {
  const d = new Date(fireDateMs);
  const dateNoYear = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const isoDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const matchingEvents = (eventsList || []).filter((e) => e && e.date === isoDate);
  if (matchingEvents.length > 0) {
    return `${dateNoYear} ${matchingEvents.map((e) => e.title).join(', ')}`;
  }
  return labelText ? `${dateNoYear} ${labelText}` : `${dateNoYear} No events planned`;
}

function formatTimerDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

function timerSublabel(totalSeconds, label) {
  if (label && label !== 'Timer') return label;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
  if (m > 0) return s > 0 ? `${m} min ${s} sec` : `${m} min`;
  return `${s} sec`;
}

async function scheduleTimerEnd(endsAt, label, totalSeconds, soundName) {
  // Capacitor LocalNotifications first when present (exclusive);
  // expo local notification only when no Capacitor plugin exists.
  // soundName rides in the payload so a notification arriving
  // while the app is open loops the selected preset (sw146).
  const remainingSeconds = Math.max(1, Math.round((endsAt - Date.now()) / 1000));
  const alarmKitId = await startTimerBridge({
    seconds: remainingSeconds,
    label: label || 'Timer',
    extra: { kind: 'timer', label: label || 'Timer', soundName: soundName || undefined },
  });
  if (alarmKitId) {
    return {
      notifId: null,
      notifIds: Array.isArray(alarmKitId?.ids) ? alarmKitId.ids : [],
      alarmKitId,
    };
  }
  try {
    const existing = await Notifications.getPermissionsAsync();
    const status = existing.granted ? existing : await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: true, allowSound: true } });
    if (!status.granted) return { notifId: null, alarmKitId: null };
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
    const notifId = await Notifications.scheduleNotificationAsync({
      content: {
        title: label || 'Timer',
        body: `${formatTimerDuration(totalSeconds)} timer ringing now`,
        sound: true,
        categoryId: 'timer',
        data: { kind: 'timer', label: label || 'Timer' },
      },
      trigger: { type: 'date', date: new Date(endsAt), channelId: 'alarms' },
    });
    return { notifId, alarmKitId: null };
  } catch (e) {
    return { notifId: null, alarmKitId: null };
  }
}

async function cancelTimerNotif(notifId) {
  if (!notifId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notifId);
  } catch (e) {
    // Already fired or gone; nothing to cancel.
  }
}

// Cancels whichever alert(s) a running/paused timer actually
// scheduled: Capacitor or expo local notification.
async function cancelTimerAlerts(timer) {
  if (!timer) return;
  if (timer.notifId) await cancelTimerNotif(timer.notifId);
  if (timer.alarmKitId) await cancelTimerBridge(timer.alarmKitId);
}

function formatStopwatch(ms) {
  const totalCs = Math.floor(ms / 10);
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

const SWIPE_REVEAL_W = 72;

// Press-and-hold a row for 0.2s and the red delete strip shows
// underneath on the right (the row pulls left) — no swipe needed.
// After the hold, swiping left also drags the row open; swiping
// right (or tapping the row) closes it again.
function SwipeableRow({ rowId, isLast, styles, onReveal, onHide, isOpen, deleteButton, style, lastStyle, children }) {
  const translateX = useRef(new Animated.Value(isOpen ? -SWIPE_REVEAL_W : 0)).current;
  const grantTimeRef = useRef(0);
  const touchStartRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const draggingRef = useRef(false);
  useEffect(
    () => () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    },
    [],
  );
  const animateTo = useCallback((value) => {
    Animated.spring(translateX, { toValue: value, useNativeDriver: true, speed: 24, bounciness: 0 }).start();
  }, [translateX]);
  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);
  // Press-and-hold (0.2s) anywhere on the row reveals the delete
  // strip. Vertical page scrolls and rightward swipes cancel the
  // hold; releasing early (a tap) cancels it too.
  const handleTouchStart = useCallback((event) => {
    const t = (event.nativeEvent && event.nativeEvent.touches && event.nativeEvent.touches[0]) || event.nativeEvent || {};
    touchStartRef.current = { x: t.pageX ?? t.locationX ?? 0, y: t.pageY ?? t.locationY ?? 0, t: Date.now() };
    clearLongPress();
    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      onReveal(rowId);
      animateTo(-SWIPE_REVEAL_W);
    }, 200);
  }, [animateTo, clearLongPress, onReveal, rowId]);
  const handleTouchMove = useCallback((event) => {
    const start = touchStartRef.current;
    if (!start) return;
    const t = (event.nativeEvent && event.nativeEvent.touches && event.nativeEvent.touches[0]) || event.nativeEvent || {};
    const dx = (t.pageX ?? t.locationX ?? 0) - start.x;
    const dy = (t.pageY ?? t.locationY ?? 0) - start.y;
    if ((Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) || dx > 30) clearLongPress();
  }, [clearLongPress]);
  const handleTouchEnd = useCallback(() => {
    clearLongPress();
  }, [clearLongPress]);
  const pressHeld = useCallback(() => {
    const start = touchStartRef.current ? touchStartRef.current.t : grantTimeRef.current;
    return Date.now() - start >= 200;
  }, []);
  // Another row took the open slot (or this row was closed
  // programmatically): slide back shut unless the finger is down.
  useEffect(() => {
    if (!draggingRef.current) animateTo(isOpen ? -SWIPE_REVEAL_W : 0);
  }, [animateTo, isOpen]);
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
        onPanResponderGrant: (_event, gesture) => {
          if (!touchStartRef.current) {
            touchStartRef.current = { x: gesture.x0, y: gesture.y0, t: Date.now() };
          }
          grantTimeRef.current = Date.now();
          draggingRef.current = true;
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_event, gesture) => {
          const held = pressHeld();
          const base = isOpen ? -SWIPE_REVEAL_W : 0;
          if (gesture.dx < -10) {
            // After the 0.2s hold the row pulls left with the finger.
            if (held || isOpen) {
              translateX.setValue(Math.max(-SWIPE_REVEAL_W, Math.min(0, base + gesture.dx)));
            }
          } else if (gesture.dx > 10) {
            clearLongPress();
            translateX.setValue(Math.max(-SWIPE_REVEAL_W, Math.min(0, base + gesture.dx)));
          }
        },
        onPanResponderRelease: (_event, gesture) => {
          draggingRef.current = false;
          clearLongPress();
          // The strip only snaps open once the press has been held
          // for 0.2s; a quick flick left alone does nothing.
          if (gesture.dx < -40 && pressHeld()) {
            onReveal(rowId);
            animateTo(-SWIPE_REVEAL_W);
          } else if (gesture.dx > 40) {
            onHide(rowId);
            animateTo(0);
          } else {
            animateTo(isOpen ? -SWIPE_REVEAL_W : 0);
          }
          touchStartRef.current = null;
        },
        onPanResponderTerminate: () => {
          draggingRef.current = false;
          clearLongPress();
          touchStartRef.current = null;
          animateTo(isOpen ? -SWIPE_REVEAL_W : 0);
        },
      }),
    [animateTo, clearLongPress, isOpen, onHide, onReveal, pressHeld, rowId, translateX],
  );
  const containerStyle = style
    ? (isLast && lastStyle ? [style, lastStyle] : style)
    : [styles.row, isLast && styles.rowLast];
  return (
    <View
      {...panResponder.panHandlers}
      style={containerStyle}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchEnd}
    >
      {deleteButton ? <View style={styles.swipeUnderlay}>{deleteButton}</View> : null}
      <Animated.View style={[styles.swipeContent, { transform: [{ translateX }] }]}>
        {children}
      </Animated.View>
    </View>
  );
}

function SwitchToggle({ on, onPress, accessibilityLabel, styles, onStyle }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel={accessibilityLabel}
      hitSlop={6}
      style={[styles.switchTrack, on && (onStyle || styles.switchTrackOn)]}
    >
      <View style={[styles.switchThumb, on && styles.switchThumbOn]} />
    </Pressable>
  );
}


const TIMERS_STORAGE_KEY = '@ischedule/timers/v1';
const SOUND_NAMES = ['iPhone Round N Round', 'Radar', 'Alerts', 'Timeless'];
const WHEEL_ITEM_H = 36;
const WHEEL_H = WHEEL_ITEM_H * 5;
// Centre-row geometry: the scrolling number lives in a fixed-width
// slot (text right-aligned), then a gap, then the static unit
// label's slot. Items and the unit overlay build the identical
// centred row, so number + label stay registered at all times and
// the whole group sits centred in its column.
const WHEEL_NUMBER_SLOT_W = 38;
const WHEEL_UNIT_GAP = 6;

const wheelStyles = StyleSheet.create({
  item: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: WHEEL_ITEM_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numberSlot: {
    width: WHEEL_NUMBER_SLOT_W,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  text: {
    fontSize: 24,
    fontWeight: '600',
  },
  unitWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: WHEEL_ITEM_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unit: {
    fontSize: 20,
    fontWeight: '600',
  },
});

// One drum-wheel column of the Timers picker. The offset (in items,
// float) lives in an Animated.Value; each rendered item tilts back
// (rotateX), scales down, greys out and fades with its distance
// from the centre, like a cylinder wrapped around the pill row.
// The rendered window follows the offset so the column loops
// forever. Dragging throws with momentum and springs to the
// nearest whole item; tapping an off-centre item scrolls it to
// the centre. The unit label stays fixed next to the number.
function WheelColumn({ count, value, unit, unitBoxW, centerColor, sideColor, onChange, onInteractionChange, labelOffset = 0, pad = false, labels = null, clamp = false, slotW = WHEEL_NUMBER_SLOT_W }) {
  const offset = useRef(new Animated.Value(value)).current;
  const offsetValueRef = useRef(value);
  const lastReportedRef = useRef(value);
  const propValueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  const onInteractionRef = useRef(onInteractionChange);
  onChangeRef.current = onChange;
  onInteractionRef.current = onInteractionChange;

  // Never leave the page locked if this column unmounts mid-gesture.
  useEffect(() => () => {
    onInteractionRef.current?.(false);
  }, []);
  const [winStart, setWinStart] = useState(() =>
    clamp ? Math.max(0, Math.min(Math.max(0, count - 25), value - 12)) : value - 8,
  );
  const dragRef = useRef({ startY: 0, startOffset: value, lastY: 0, lastT: 0, velocity: 0, moved: 0, grantY: null, active: false });
  const busyRef = useRef(false);
  const wheelTargetRef = useRef(null);
  const columnRef = useRef(null);

  const mod = (n) => ((n % count) + count) % count;
  const clampIndex = (n) => Math.max(0, Math.min(count - 1, n));
  const clampOffset = (v) => (clamp ? Math.max(-0.45, Math.min(count - 1 + 0.45, v)) : v);

  useEffect(() => {
    const id = offset.addListener(({ value: v }) => {
      offsetValueRef.current = v;
      const center = Math.round(v);
      setWinStart((ws) => {
        if (clamp) {
          const maxStart = Math.max(0, count - 25);
          if (center < ws + 6 || center > ws + 18) {
            return Math.min(maxStart, Math.max(0, center - 12));
          }
          return ws;
        }
        return center < ws + 5 || center > ws + 11 ? center - 8 : ws;
      });
      const m = clamp ? clampIndex(center) : mod(center);
      if (m !== lastReportedRef.current) {
        lastReportedRef.current = m;
        onChangeRef.current?.(m);
      }
    });
    return () => offset.removeListener(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset, count]);

  // External changes (recent replay, X reset): spring to the
  // nearest position congruent to the new value.
  useEffect(() => {
    if (propValueRef.current === value) return;
    propValueRef.current = value;
    if (dragRef.current.active || busyRef.current) return;
    const currentAbs = Math.round(offsetValueRef.current);
    if (clamp) {
      if (clampIndex(currentAbs) === value) return;
      offset.stopAnimation();
      busyRef.current = true;
      Animated.spring(offset, {
        toValue: value,
        stiffness: 170,
        damping: 22,
        mass: 0.7,
        useNativeDriver: false,
      }).start(() => {
        busyRef.current = false;
      });
      return;
    }
    const currentMod = mod(currentAbs);
    if (currentMod === value) return;
    let delta = value - currentMod;
    if (delta > count / 2) delta -= count;
    if (delta < -count / 2) delta += count;
    offset.stopAnimation();
    busyRef.current = true;
    Animated.spring(offset, {
      toValue: currentAbs + delta,
      stiffness: 170,
      damping: 22,
      mass: 0.7,
      useNativeDriver: false,
    }).start(() => {
      busyRef.current = false;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, count, offset]);

  const scrollByWheelDelta = (dy) => {
    if (!dy) return;
    // Two-stop columns (AM/PM): scrolling either way toggles to
    // the other stop. Bounded rounding otherwise dead-ends half
    // the scrolls — wheel-down from AM (index 0) clamps back to
    // AM and wheel-up from PM clamps back to PM, so the picker
    // feels stuck. One toggle per animation (busy guard) keeps
    // trackpad bursts to a single flip.
    if (clamp && count === 2) {
      if (busyRef.current) return;
      const target = 1 - clampIndex(Math.round(offsetValueRef.current));
      wheelTargetRef.current = target;
      busyRef.current = true;
      onInteractionRef.current?.(true);
      offset.stopAnimation();
      Animated.spring(offset, {
        toValue: target,
        stiffness: 170,
        damping: 22,
        mass: 0.7,
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) {
          busyRef.current = false;
          wheelTargetRef.current = null;
          onInteractionRef.current?.(false);
        }
      });
      return;
    }
    const start = wheelTargetRef.current ?? offsetValueRef.current;
    // One wheel event moves exactly one item, however large the
    // reported delta is — a mouse-wheel notch reports ~100px,
    // which at item height used to jump 2-3 numbers at once.
    const step = dy < 0 ? 1 : -1;
    let next = Math.round(start) + step;
    if (clamp) next = clampIndex(next);
    const target = next;
    wheelTargetRef.current = next;
    busyRef.current = true;
    onInteractionRef.current?.(true);
    offset.stopAnimation();
    Animated.spring(offset, {
      toValue: target,
      stiffness: 170,
      damping: 22,
      mass: 0.7,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) {
        busyRef.current = false;
        wheelTargetRef.current = null;
        onInteractionRef.current?.(false);
      }
    });
  };

  // Web: non-passive native wheel listener on the column node so
  // wheeling over a column moves only this wheel — the page behind
  // it cannot scroll (preventDefault on a passive listener would
  // be ignored by the browser).
  useEffect(() => {
    const node = columnRef.current;
    if (!node || typeof node.addEventListener !== 'function') return undefined;
    const handler = (nativeEvent) => {
      if (!nativeEvent.deltaY) return;
      nativeEvent.preventDefault();
      nativeEvent.stopPropagation();
      const modeScale =
        nativeEvent.deltaMode === 1 ? 16 : nativeEvent.deltaMode === 2 ? WHEEL_ITEM_H * 5 : 1;
      scrollByWheelDelta(nativeEvent.deltaY * modeScale);
    };
    node.addEventListener('wheel', handler, { passive: false });
    return () => node.removeEventListener('wheel', handler);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponderCapture: () => true,
        onStartShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dy) > 5 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
        onPanResponderGrant: (event, gestureState) => {
          busyRef.current = false;
          wheelTargetRef.current = null;
          onInteractionRef.current?.(true);
          offset.stopAnimation();
          const startY = event?.nativeEvent?.pageY ?? gestureState.moveY;
          dragRef.current = {
            startY,
            startOffset: offsetValueRef.current,
            lastY: startY,
            lastT: Date.now(),
            velocity: 0,
            moved: 0,
            active: true,
            grantY: event?.nativeEvent?.locationY ?? null,
          };
        },
        onPanResponderMove: (event, gestureState) => {
          const d = dragRef.current;
          const now = Date.now();
          // Content follows the finger 1:1: drag up (dy < 0) moves
          // the numbers up and the value increases; drag down does
          // the reverse.
          const dyTotal = gestureState.dy;
          d.moved = Math.max(d.moved, Math.abs(dyTotal));
          const currentY = event?.nativeEvent?.pageY ?? gestureState.moveY;
          const dt = (now - d.lastT) / 1000;
          if (dt > 0.016 && currentY != null && d.lastY != null) {
            const instVel = -((currentY - d.lastY) / dt) / WHEEL_ITEM_H;
            d.velocity = d.velocity * 0.7 + instVel * 0.3;
            d.lastY = currentY;
            d.lastT = now;
          }
          offset.setValue(clampOffset(d.startOffset - dyTotal / WHEEL_ITEM_H));
        },
        onPanResponderRelease: () => {
          // Release the interaction immediately (not only when the
          // settle spring lands): a tab switch unmounting this
          // column mid-settle must never strand the page lock.
          // The spring callback below re-releases as a backstop.
          onInteractionRef.current?.(false);
          const d = dragRef.current;
          const current = offsetValueRef.current;
          let target;
          if (d.moved < 8 && d.grantY != null) {
            target = Math.round(current + (d.grantY - WHEEL_H / 2) / WHEEL_ITEM_H);
          } else if (clamp && count === 2 && (d.moved >= 20 || Math.abs(d.velocity) > 2.5)) {
            // AM/PM: any decisive swipe toggles to the other stop
            // (see scrollByWheelDelta) instead of snapping back to
            // the bound the swipe started from.
            target = 1 - clampIndex(Math.round(d.startOffset));
          } else {
            target = Math.round(current + Math.max(-40, Math.min(40, d.velocity * 0.22)));
          }
          if (clamp) target = clampIndex(target);
          d.active = false;
          busyRef.current = true;
          Animated.spring(offset, {
            toValue: target,
            stiffness: 160,
            damping: 21,
            mass: 0.55,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished) busyRef.current = false;
            // Always release the interaction (even if the settle
            // spring was cut short): leaving it held would keep
            // the page swipe locked forever.
            onInteractionRef.current?.(false);
          });
        },
        onPanResponderTerminate: () => {
          onInteractionRef.current?.(false);
          dragRef.current.active = false;
          busyRef.current = true;
          Animated.spring(offset, {
            toValue: clamp ? clampIndex(Math.round(offsetValueRef.current)) : Math.round(offsetValueRef.current),
            stiffness: 160,
            damping: 21,
            mass: 0.55,
            useNativeDriver: false,
          }).start(({ finished }) => {
            if (finished) busyRef.current = false;
            onInteractionRef.current?.(false);
          });
        },
      }),
    [offset],
  );

  const items = [];
  const windowEnd = clamp ? Math.min(count, winStart + 25) : winStart + 17;
  for (let k = clamp ? Math.max(0, winStart) : winStart; k < windowEnd; k++) items.push(k);

  return (
    <View ref={columnRef} style={{ flex: 1, height: WHEEL_H }} {...panResponder.panHandlers}>
      {items.map((k) => {
        const translateY = offset.interpolate({
          inputRange: [k - 1, k, k + 1],
          outputRange: [WHEEL_ITEM_H, 0, -WHEEL_ITEM_H],
        });
        const rotateX = offset.interpolate({
          inputRange: [k - 2.5, k - 1, k, k + 1, k + 2.5],
          outputRange: ['-30deg', '-12deg', '0deg', '12deg', '30deg'],
        });
        const scale = offset.interpolate({
          inputRange: [k - 2, k, k + 2],
          outputRange: [0.74, 1, 0.74],
        });
        const opacity = offset.interpolate({
          inputRange: [k - 2.6, k - 1.4, k, k + 1.4, k + 2.6],
          outputRange: [0, 0.55, 1, 0.55, 0],
        });
        const color = offset.interpolate({
          inputRange: [k - 1, k, k + 1],
          outputRange: [sideColor, centerColor, sideColor],
        });
        return (
          <Animated.View
            key={k}
            pointerEvents="none"
            style={[
              wheelStyles.item,
              {
                top: WHEEL_H / 2 - WHEEL_ITEM_H / 2,
                transform: [{ perspective: 700 }, { translateY }, { rotateX }, { scale }],
              },
            ]}
          >
            <View style={[wheelStyles.numberSlot, { width: slotW, alignItems: labels ? 'center' : 'flex-end' }]}>
              <Animated.Text style={[wheelStyles.text, { color, opacity }]}>
                {clamp && (k < 0 || k >= count) ? '' : labels ? labels[clamp ? k : mod(k)] : pad ? String(mod(k) + labelOffset).padStart(2, '0') : mod(k) + labelOffset}
              </Animated.Text>
            </View>
            <View style={{ width: WHEEL_UNIT_GAP + unitBoxW }} />
          </Animated.View>
        );
      })}
      <View pointerEvents="none" style={[wheelStyles.unitWrap, { top: WHEEL_H / 2 - WHEEL_ITEM_H / 2 }]}>
        <View style={{ width: slotW }} />
        <Text numberOfLines={1} style={[wheelStyles.unit, { color: centerColor, width: unitBoxW, marginLeft: WHEEL_UNIT_GAP }]}>
          {unit}
        </Text>
      </View>
    </View>
  );
}

export default function TimerPage({ events = [] } = {}) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const insets = useSafeAreaInsets();
  const [tabIndex, setTabIndex] = useState(DEFAULT_TAB_INDEX);
  const [editing, setEditing] = useState(false);
  const [alarms, setAlarms] = useState(INITIAL_ALARMS);
  const [alarmsLoaded, setAlarmsLoaded] = useState(false);
  // sw181: ids of schedule alarms added externally (App) while
  // the initial storage load is still in flight, so the load
  // merge below cannot overwrite them away.
  const externalScheduleAlarmIdsRef = useRef(new Set());
  const [swipeDeleteId, setSwipeDeleteId] = useState(null);
  const alarmPressRef = useRef({ id: null, t: 0 });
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

  // Timers tab: wheel selection, label/sound, recents, active timer.
  const [timerHms, setTimerHms] = useState({ h: 0, m: 0, s: 0 });
  // Live wheel position lives in a ref while scrolling so the page
  // does not re-render on every index tick mid-scroll (the lag);
  // state flushes when the wheel settles.
  const timerHmsRef = useRef({ h: 0, m: 0, s: 0 });
  const wheelActiveRef = useRef(false);
  const [timerLabel, setTimerLabel] = useState('Timer');
  const [timerSoundIdx, setTimerSoundIdx] = useState(0);
  const [recents, setRecents] = useState([]);
  const [activeTimer, setActiveTimer] = useState(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [wheelActive, setWheelActive] = useState(false);
  const handleWheelInteraction = useCallback((active) => {
    wheelActiveRef.current = active;
    setWheelActive(active);
    setPageDragLocked(active);
    if (!active) setTimerHms({ ...timerHmsRef.current });
  }, []);
  const timersLoadedRef = useRef(false);

  // Bottom pill slide + squash (same motion as the top toggle).
  const [barWidth, setBarWidth] = useState(0);
  const progress = useRef(new Animated.Value(DEFAULT_TAB_INDEX)).current;
  const squash = useRef(new Animated.Value(0)).current;
  const progressValueRef = useRef(DEFAULT_TAB_INDEX);
  const dragStartProgressRef = useRef(0);
  const tapStartXRef = useRef(null);
  const barLeftRef = useRef(0);
  const tabBarRef = useRef(null);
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
            const restored = parsed.map((a) => ({
              ...a,
              notifId: a.notifId ?? null,
              notifIds: Array.isArray(a.notifIds) ? a.notifIds : [],
              alarmKitId: a.alarmKitId ?? null,
              repeatDays:
                Array.isArray(a.repeatDays) && a.repeatDays.length === 7
                  ? a.repeatDays
                  : derivedRepeatFromLabel(a.label),
              soundIdx: typeof a.soundIdx === 'number' ? a.soundIdx : 0,
              snoozeOn: a.snoozeOn !== false,
              snoozeMinutes: snapSnoozeMinutes(a.snoozeMinutes),
            }));
            const effectiveAlarms = isUntouchedLegacySeed(restored)
              ? INITIAL_ALARMS
              : restored;
            setAlarms((prev) => {
              const loadedIds = new Set(
                effectiveAlarms.map((a) => String(a.id)),
              );
              const external = prev.filter(
                (a) =>
                  externalScheduleAlarmIdsRef.current.has(String(a.id)) &&
                  !loadedIds.has(String(a.id)),
              );
              return external.length ? [...effectiveAlarms, ...external] : effectiveAlarms;
            });
            for (const alarm of effectiveAlarms) {
              if (!alarm.on) continue;
              // sw181: schedule alarms already have an exact-date
              // notification pending (scheduled at save time in
              // App) — cancelling/re-arming generically here
              // would move them off their event date.
              if (alarm.eventDate) continue;
              await cancelAlarm(alarm);
              const scheduled = await scheduleAlarm(alarm, { alertOnError: false });
              if ((scheduled.ids.length > 0 || scheduled.alarmKitId) && !cancelled) {
                setAlarms((prev) =>
                  prev.map((a) =>
                    a.id === alarm.id
                      ? {
                          ...a,
                          notifIds: scheduled.ids,
                          notifId: scheduled.ids[0] || null,
                          alarmKitId: scheduled.alarmKitId ?? a.alarmKitId ?? null,
                        }
                      : a,
                  ),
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

  // sw181: a Schedule-alarm event save in App appends the alarm
  // to storage and emits it here, so it appears under Alarms
  // immediately (the persist effect above then re-saves state).
  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      SCHEDULE_ALARM_ADDED_EVENT,
      (incoming) => {
        if (!incoming || incoming.id == null) return;
        externalScheduleAlarmIdsRef.current.add(String(incoming.id));
        setAlarms((prev) => {
          const exists = prev.some(
            (a) => String(a.id) === String(incoming.id),
          );
          if (!exists) return [...prev, incoming];
          return prev.map((a) =>
            String(a.id) === String(incoming.id) ? { ...a, ...incoming } : a,
          );
        });
      },
    );
    return () => sub.remove();
  }, []);

  const toggleAlarm = async (alarm) => {
    if (alarm.on) {
      await cancelDirectNotification(directAlarmNotifIdRef);
      await cancelAlarm(alarm);
      setAlarms((prev) =>
        prev.map((a) => (a.id === alarm.id ? { ...a, on: false, notifId: null, notifIds: [] } : a)),
      );
      return;
    }
    // sw143/sw144: direct LocalNotifications wiring in the
    // handler (before any early return below) - queues a system
    // notification straight from the tap, independent of the
    // bridge burst scheduled under it. Body shows the fire
    // date + that day's events; id stored for toggle-off
    // cancel. Missing plugin / throws alert visibly.
    {
      const directPlugin = window.Capacitor?.Plugins?.LocalNotifications;
      if (!directPlugin) {
        try { alert('LocalNotifications plugin missing'); } catch (e) {}
      } else if (alarm.eventDate && secondsUntilAlarm(alarm) <= 0) {
        // sw181: passed schedule alarm — schedule nothing now;
        // scheduleAlarm below also returns unarmed.
      } else {
        try {
          if (directAlarmNotifIdRef.current) {
            await window.Capacitor?.Plugins?.LocalNotifications?.cancel({ notifications: [{ id: directAlarmNotifIdRef.current }] });
            directAlarmNotifIdRef.current = null;
          }
          const directId = Math.floor(Math.random() * 2000000000) + 1;
          await window.Capacitor?.Plugins?.LocalNotifications?.schedule({
            notifications: [{ id: directId, title: alarm.label || 'Alarm', body: formatEndNotificationBody(Date.now() + secondsUntilAlarm(alarm) * 1000, events, alarm.label), schedule: { at: new Date(Date.now() + secondsUntilAlarm(alarm) * 1000) } }],
          });
          directAlarmNotifIdRef.current = directId;
        } catch (e) {
          try { alert('Notif Error: ' + (e?.message || e)); } catch (_) {}
        }
      }
    }
    // Schedule first so the state we persist carries the id.
    const scheduled = await scheduleAlarm(alarm);
    const armed =
      (scheduled.ids && scheduled.ids.length > 0) ||
      (scheduled.alarmKitId && scheduled.alarmKitId !== 'capacitor-failed');
    if (!armed) {
      // Nothing was actually scheduled (notification permission
      // denied, or no notification plugin in this build) - the
      // alarm could not ring with the screen locked or the app
      // closed, so leave it off and say why instead of faking on.
      try {
        alert(
          'Notifications are not allowed, so this alarm cannot ring when the app is closed. Allow notifications in iPhone Settings > Ischedule > Notifications, then turn the alarm on again.',
        );
      } catch (e) {}
      return;
    }
    setAlarms((prev) =>
      prev.map((a) =>
        a.id === alarm.id
          ? {
              ...a,
              on: true,
              notifIds: scheduled.ids,
              notifId: scheduled.ids[0] || null,
              alarmKitId: scheduled.alarmKitId ?? a.alarmKitId ?? null,
            }
          : a,
      ),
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
    // Full wheel-interaction release (not just the state flag):
    // also drops the page-drag lock + syncs the wheel refs, so a
    // tab switch mid-wheel-settle can never strand the lock.
    handleWheelInteraction(false);
    // Sync the pill refs NOW: the settle timing below is native-
    // driven, so the listener-backed ref lags until it completes
    // and a fast follow-up drag would start from the old tab.
    progressValueRef.current = index;
    dragStartProgressRef.current = index;
    // Keep the pill highlight glued to the tab: taps (and any
    // switch that bypasses a drag) must move the pill too, or
    // the next drag starts from a stale position and snaps back.
    progress.stopAnimation();
    Animated.timing(progress, {
      toValue: index,
      duration: 220,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  };

  const settleBottomPill = () => {
    const targetIndex = Math.max(
      0,
      Math.min(SUBTABS.length - 1, Math.round(progressValueRef.current)),
    );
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
    if (
      tapMaxDxRef.current < Math.max(10, segmentWidth * 0.45) &&
      tappedX != null &&
      segmentWidth > 0
    ) {
      const targetIndex = Math.max(
        0,
        Math.min(
          SUBTABS.length - 1,
          Math.floor((tappedX - 4) / segmentWidth),
        ),
      );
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
          // Claim the touch the moment it lands on the pill bar so
          // the page carousel can never steal it, however hard the
          // swipe: pill drags only ever settle on its own segments.
          // Taps then arrive via the release fallback below, which
          // uses the window-relative start X recorded at touch
          // start (pageX - barLeft) to pick the tapped segment.
          setPageDragLocked(true);
          return true;
        },
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dx) > 6 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          const ne = event?.nativeEvent;
          // Window-relative pageX minus the bar's window-left is
          // bar-relative; locationX is relative to the tapped
          // child segment and must not be used here.
          // Only overwrite with a window-relative pageX: the
          // touch-start capture already recorded the start X,
          // and the grant event's locationX is child-relative
          // (would make every tap select segment 0).
          if (ne && ne.pageX != null) {
            tapStartXRef.current = ne.pageX - barLeftRef.current;
          }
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
          progressValueRef.current = next;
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

  const pressStopwatchLap = () => {
    if (!swRunning) return;
    const lapMs = swElapsed - swLastLapRef.current;
    swLastLapRef.current = swElapsed;
    setSwLaps((prev) => [...prev, { id: prev.length + 1, ms: lapMs }]);
  };

  const pressStopwatchLeft = () => {
    if (swRunning) {
      // While running the left button is Lap (Stop lives only on
      // the right button; Reset returns once stopped).
      pressStopwatchLap();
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
      <Ionicons name="trash" size={15} color="#FFFFFF" />
    </Pressable>
  );

  // ---- Timers tab logic ----
  const activeTimerRef = useRef(null);
  useEffect(() => {
    activeTimerRef.current = activeTimer;
  }, [activeTimer]);

  // sw144: ids of the direct (handler-fired) notifications, so
  // pause/cancel/toggle-off cancel them via the plugin.
  const directTimerNotifIdRef = useRef(null);
  const directAlarmNotifIdRef = useRef(null);
  const cancelDirectNotification = async (ref) => {
    const id = ref.current;
    ref.current = null;
    if (!id) return;
    try {
      await window.Capacitor?.Plugins?.LocalNotifications?.cancel({ notifications: [{ id }] });
    } catch (e) {}
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(TIMERS_STORAGE_KEY);
        if (!cancelled && raw) {
          const data = JSON.parse(raw);
          if (Array.isArray(data.recents)) setRecents(data.recents);
          if (typeof data.label === 'string') setTimerLabel(data.label);
          if (typeof data.soundIdx === 'number') setTimerSoundIdx(data.soundIdx);
          if (data.activeTimer) {
            const at = data.activeTimer;
            if (at.endsAt && at.endsAt <= Date.now()) {
              setActiveTimer(null);
            } else {
              setActiveTimer(at);
              if (at.endsAt && !at.notifId && !at.alarmKitId) {
                scheduleTimerEnd(at.endsAt, at.label, at.totalSeconds).then((scheduled) => {
                  if (scheduled && (scheduled.notifId || scheduled.alarmKitId)) {
                    setActiveTimer((prev) =>
                      prev && prev.endsAt === at.endsAt
                        ? { ...prev, notifId: scheduled.notifId, alarmKitId: scheduled.alarmKitId }
                        : prev,
                    );
                  }
                });
              }
            }
          }
        }
      } catch (e) {
        // Corrupt save: fall back to defaults.
      }
      if (!cancelled) timersLoadedRef.current = true;
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!timersLoadedRef.current) return;
    AsyncStorage.setItem(
      TIMERS_STORAGE_KEY,
      JSON.stringify({
        recents,
        hms: timerHms,
        label: timerLabel,
        soundIdx: timerSoundIdx,
        activeTimer,
      }),
    ).catch(() => {});
  }, [recents, timerHms, timerLabel, timerSoundIdx, activeTimer]);

  const activeEndsAt = activeTimer?.endsAt || null;
  useEffect(() => {
    if (!activeEndsAt) return undefined;
    const iv = setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      if (activeEndsAt <= now) {
        startAlarmChime(activeTimerRef.current?.label || 'Timer', SOUND_NAMES[activeTimerRef.current?.soundIdx || 0]);
        setActiveTimer(null);
      }
    }, 200);
    return () => clearInterval(iv);
  }, [activeEndsAt]);

  // In-app alarm chime (sw131): while the app is open, chime
  // when an enabled alarm's time arrives (scheduled local
  // notifications carry their own sound when backgrounded).
  const alarmsLiveRef = useRef(alarms);
  alarmsLiveRef.current = alarms;
  const alarmChimeFiredRef = useRef(new Set());
  useEffect(() => {
    const iv = setInterval(() => {
      const now = new Date();
      for (const alarm of alarmsLiveRef.current || []) {
        if (!alarm.on) continue;
        const days =
          Array.isArray(alarm.repeatDays) && alarm.repeatDays.length === 7
            ? alarm.repeatDays
            : derivedRepeatFromLabel(alarm.label);
        if (days.some(Boolean) && !days[now.getDay()]) continue;
        const hour24 = alarm.period === 'PM' ? (alarm.hour % 12) + 12 : alarm.hour % 12;
        const occ = new Date(now);
        occ.setHours(hour24, alarm.minute, 0, 0);
        const key = `${alarm.id}@${occ.getTime()}`;
        if (
          now >= occ &&
          now.getTime() < occ.getTime() + 1500 &&
          !alarmChimeFiredRef.current.has(key)
        ) {
          alarmChimeFiredRef.current.add(key);
          startAlarmChime(alarm.label || 'Alarm', ALARM_SOUNDS[alarm.soundIdx || 0]);
        }
      }
    }, 500);
    return () => clearInterval(iv);
  }, []);

  const startTimerFromPicker = async () => {
    unlockAlarmAudio(); // sw149: iOS gesture unlock (synchronous, pre-await)
    const hms = timerHmsRef.current;
    const totalSeconds = hms.h * 3600 + hms.m * 60 + hms.s;
    const labelText = timerLabel.trim() || 'Timer';
    // sw143/sw144: direct LocalNotifications wiring in the
    // handler (before any early return) - queues a system
    // notification straight from the tap, independent of the
    // bridge burst scheduled below. Body shows the fire date +
    // that day's events; the id is stored so pause/cancel calls
    // plugin.cancel. Missing plugin / throws alert visibly.
    {
      const directPlugin = window.Capacitor?.Plugins?.LocalNotifications;
      if (!directPlugin) {
        try { alert('LocalNotifications plugin missing'); } catch (e) {}
      } else {
        try {
          if (directTimerNotifIdRef.current) {
            await window.Capacitor?.Plugins?.LocalNotifications?.cancel({ notifications: [{ id: directTimerNotifIdRef.current }] });
            directTimerNotifIdRef.current = null;
          }
          const directId = Math.floor(Math.random() * 2000000000) + 1;
          await window.Capacitor?.Plugins?.LocalNotifications?.schedule({
            notifications: [{ id: directId, title: labelText, body: formatEndNotificationBody(Date.now() + totalSeconds * 1000, events, labelText), schedule: { at: new Date(Date.now() + totalSeconds * 1000) } }],
          });
          directTimerNotifIdRef.current = directId;
        } catch (e) {
          try { alert('Notif Error: ' + (e?.message || e)); } catch (_) {}
        }
      }
    }
    if (totalSeconds <= 0) return;
    setTimerHms({ ...hms });
    const recentId = `${totalSeconds}|${labelText}`;
    setRecents((prev) => {
      const existing = prev.find((r) => r.totalSeconds === totalSeconds && r.label === labelText);
      const entry = existing ? { ...existing, soundIdx: timerSoundIdx } : { id: recentId, totalSeconds, label: labelText, soundIdx: timerSoundIdx };
      return [entry, ...prev.filter((r) => r.id !== entry.id)].slice(0, 20);
    });
    const previous = activeTimerRef.current;
    cancelTimerAlerts(previous);
    const endsAt = Date.now() + totalSeconds * 1000;
    const scheduled = await scheduleTimerEnd(endsAt, labelText, totalSeconds, SOUND_NAMES[timerSoundIdx]);
    setActiveTimer({ recentId, label: labelText, totalSeconds, soundIdx: timerSoundIdx, endsAt, remainingMs: null, notifId: scheduled.notifId, alarmKitId: scheduled.alarmKitId });
    setNowMs(Date.now());
  };

  const pauseTimer = () => {
    const at = activeTimerRef.current;
    if (!at?.endsAt) return;
    const remainingMs = Math.max(0, at.endsAt - Date.now());
    cancelTimerAlerts(at);
    cancelDirectNotification(directTimerNotifIdRef).catch(() => {});
    setActiveTimer({ ...at, endsAt: null, remainingMs, notifId: null, alarmKitId: null });
  };

  const resumeTimer = async () => {
    unlockAlarmAudio(); // sw149: same-gesture unlock as Start
    const at = activeTimerRef.current;
    if (!at || at.endsAt || at.remainingMs == null) return;
    const endsAt = Date.now() + at.remainingMs;
    const scheduled = await scheduleTimerEnd(endsAt, at.label, at.totalSeconds, SOUND_NAMES[at.soundIdx || 0]);
    setActiveTimer({ ...at, endsAt, remainingMs: null, notifId: scheduled.notifId, alarmKitId: scheduled.alarmKitId });
    setNowMs(Date.now());
  };

  const cancelActiveTimer = () => {
    const at = activeTimerRef.current;
    cancelTimerAlerts(at);
    cancelDirectNotification(directTimerNotifIdRef).catch(() => {});
    setActiveTimer(null);
    timerHmsRef.current = { h: 0, m: 0, s: 0 };
    setTimerHms(timerHmsRef.current);
  };

  const mainTimerPress = () => {
    const at = activeTimerRef.current;
    if (at?.endsAt) pauseTimer();
    else if (at) resumeTimer();
    else startTimerFromPicker();
  };

  const playRecent = async (recent) => {
    unlockAlarmAudio(); // sw149: iOS gesture unlock (synchronous, pre-await)
    // sw143/sw144: direct LocalNotifications wiring in the
    // handler (before any early return) - see startTimerFromPicker.
    {
      const directPlugin = window.Capacitor?.Plugins?.LocalNotifications;
      if (!directPlugin) {
        try { alert('LocalNotifications plugin missing'); } catch (e) {}
      } else {
        try {
          if (directTimerNotifIdRef.current) {
            await window.Capacitor?.Plugins?.LocalNotifications?.cancel({ notifications: [{ id: directTimerNotifIdRef.current }] });
            directTimerNotifIdRef.current = null;
          }
          const directId = Math.floor(Math.random() * 2000000000) + 1;
          await window.Capacitor?.Plugins?.LocalNotifications?.schedule({
            notifications: [{ id: directId, title: recent.label || 'Timer', body: formatEndNotificationBody(Date.now() + recent.totalSeconds * 1000, events, recent.label), schedule: { at: new Date(Date.now() + recent.totalSeconds * 1000) } }],
          });
          directTimerNotifIdRef.current = directId;
        } catch (e) {
          try { alert('Notif Error: ' + (e?.message || e)); } catch (_) {}
        }
      }
    }
    timerHmsRef.current = {
      h: Math.floor(recent.totalSeconds / 3600),
      m: Math.floor((recent.totalSeconds % 3600) / 60),
      s: recent.totalSeconds % 60,
    };
    setTimerHms(timerHmsRef.current);
    setTimerLabel(recent.label || 'Timer');
    const at = activeTimerRef.current;
    cancelTimerAlerts(at);
    const endsAt = Date.now() + recent.totalSeconds * 1000;
    const scheduled = await scheduleTimerEnd(endsAt, recent.label, recent.totalSeconds, SOUND_NAMES[recent.soundIdx || 0]);
    setActiveTimer({
      recentId: recent.id,
      label: recent.label,
      totalSeconds: recent.totalSeconds,
      soundIdx: typeof recent.soundIdx === 'number' ? recent.soundIdx : 0,
      endsAt,
      remainingMs: null,
      notifId: scheduled.notifId,
      alarmKitId: scheduled.alarmKitId,
    });
    setNowMs(Date.now());
  };

  const deleteRecent = (recent) => {
    setRecents((prev) => prev.filter((r) => r.id !== recent.id));
    const at = activeTimerRef.current;
    if (at && at.recentId === recent.id) {
      cancelTimerAlerts(at);
      setActiveTimer(null);
    }
  };

  const renderTimers = () => {
    const isLight = palette === paletteLight;
    const centerPillBg = isLight ? '#E7E7EC' : '#1C1C1E';
    const centerText = isLight ? '#1C1C1E' : '#FFFFFF';
    const fadeColor = palette.bg;
    const running = Boolean(activeTimer?.endsAt);
    const activeRemainingMs = activeTimer
      ? activeTimer.endsAt
        ? Math.max(0, activeTimer.endsAt - nowMs)
        : activeTimer.remainingMs || 0
      : 0;
    return (
      <View>
        <View style={styles.wheelWrap}>
          <View style={[styles.wheelPill, { backgroundColor: centerPillBg }]} pointerEvents="none" />
          <View style={styles.wheelRow}>
            <WheelColumn count={100} clamp value={timerHms.h} unit="hours" unitBoxW={68} centerColor={centerText} sideColor="#8E8E93" fadeColor={fadeColor} onInteractionChange={handleWheelInteraction} onChange={(v) => { timerHmsRef.current = { ...timerHmsRef.current, h: v }; if (!wheelActiveRef.current) setTimerHms(timerHmsRef.current); }} />
            <WheelColumn count={100} clamp value={timerHms.m} unit="min" unitBoxW={46} centerColor={centerText} sideColor="#8E8E93" fadeColor={fadeColor} onInteractionChange={handleWheelInteraction} onChange={(v) => { timerHmsRef.current = { ...timerHmsRef.current, m: v }; if (!wheelActiveRef.current) setTimerHms(timerHmsRef.current); }} />
            <WheelColumn count={100} clamp value={timerHms.s} unit="sec" unitBoxW={44} centerColor={centerText} sideColor="#8E8E93" fadeColor={fadeColor} onInteractionChange={handleWheelInteraction} onChange={(v) => { timerHmsRef.current = { ...timerHmsRef.current, s: v }; if (!wheelActiveRef.current) setTimerHms(timerHmsRef.current); }} />
          </View>
          <LinearGradient colors={[fadeColor, 'transparent']} style={styles.wheelFadeTop} pointerEvents="none" />
          <LinearGradient colors={['transparent', fadeColor]} style={styles.wheelFadeBottom} pointerEvents="none" />
        </View>
        {activeTimer ? (
          <Text style={styles.timerStatus}>
            {formatTimerDuration(Math.ceil(activeRemainingMs / 1000))} remaining
          </Text>
        ) : null}
        <View style={styles.timerButtonsRow}>
          <Pressable onPress={cancelActiveTimer} accessibilityRole="button" accessibilityLabel="Cancel timer" style={styles.timerCircleBtn}>
            <Ionicons name="close" size={30} color="#8E8E93" />
          </Pressable>
          <Pressable onPress={mainTimerPress} accessibilityRole="button" accessibilityLabel={running ? 'Pause timer' : 'Start timer'} style={[styles.timerCircleBtn, styles.timerPlayBtn]}>
            <Ionicons name={running ? 'pause' : 'play'} size={32} color={GREEN} />
          </Pressable>
        </View>
        <View style={styles.timerCard}>
          <View style={styles.timerCardRow}>
            <Text style={styles.timerCardLabel}>Label</Text>
            <TextInput value={timerLabel} onChangeText={setTimerLabel} onFocus={(event) => placeCursorAtEnd(event, timerLabel)} style={styles.timerCardInput} placeholder="Timer" placeholderTextColor={palette.textFaint} returnKeyType="done" maxLength={30} />
          </View>
          <View style={styles.timerCardDivider} />
          <Pressable onPress={() => { const next = (timerSoundIdx + 1) % SOUND_NAMES.length; setTimerSoundIdx(next); previewAlarmSound(SOUND_NAMES[next]); }} accessibilityRole="button" accessibilityLabel="Timer sound" style={styles.timerCardRow}>
            <Text style={styles.timerCardLabel}>Sound</Text>
            <View style={styles.timerSoundValue}>
              <Text style={styles.timerCardValue} numberOfLines={1}>{SOUND_NAMES[timerSoundIdx]}</Text>
              <Ionicons name="chevron-forward" size={18} color={palette.textFaint} />
            </View>
          </Pressable>
        </View>
        <Text style={styles.recentsTitle}>Recents</Text>
        {recents.length === 0 ? <Text style={styles.noRecents}>No recent timers</Text> : null}
        {recents.map((recent, recentIndex) => {
          const isActiveRecent = Boolean(activeTimer) && activeTimer.recentId === recent.id;
          const recentRemainingMs = isActiveRecent
            ? activeTimer.endsAt
              ? Math.max(0, activeTimer.endsAt - nowMs)
              : activeTimer.remainingMs || 0
            : 0;
          const bigText = isActiveRecent
            ? formatTimerDuration(Math.ceil(recentRemainingMs / 1000))
            : formatTimerDuration(recent.totalSeconds);
          const recentRunning = isActiveRecent && Boolean(activeTimer.endsAt);
          return (
            <SwipeableRow
              key={recent.id}
              rowId={`recent-${recent.id}`}
              isLast={recentIndex === recents.length - 1}
              styles={styles}
              style={styles.recentRow}
              onReveal={revealSwipeDelete}
              onHide={hideSwipeDelete}
              isOpen={swipeDeleteId === `recent-${recent.id}`}
              deleteButton={(
                <Pressable
                  onPress={() => deleteRecent(recent)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete recent timer ${formatTimerDuration(recent.totalSeconds)}`}
                  style={styles.swipeUnderlayHit}
                >
                  <DangerGlossFill />
                  <Ionicons name="trash" size={20} color="#FFFFFF" />
                </Pressable>
              )}
            >
              <View style={styles.recentTexts}>
                <Text style={[styles.recentTime, isActiveRecent ? styles.recentTimeActive : null]}>{bigText}</Text>
                <Text style={styles.recentSub}>{timerSublabel(recent.totalSeconds, recent.label)}</Text>
              </View>
              {editing ? (
                <Pressable onPress={() => deleteRecent(recent)} accessibilityRole="button" accessibilityLabel={`Delete recent timer ${formatTimerDuration(recent.totalSeconds)}`} style={styles.recentDeleteBtn}>
                  <DangerGlossFill />
                  <Ionicons name="trash" size={15} color="#FFFFFF" />
                </Pressable>
              ) : (
                <Pressable onPress={() => (isActiveRecent ? mainTimerPress() : playRecent(recent))} accessibilityRole="button" accessibilityLabel={recentRunning ? 'Pause recent timer' : 'Play recent timer'} style={styles.recentPlayBtn}>
                  <Ionicons name={recentRunning ? 'pause' : 'play'} size={24} color={GREEN} />
                </Pressable>
              )}
            </SwipeableRow>
          );
        })}
      </View>
    );
  };

  // ---- Add/Edit Alarm sheet (slide-up modal) ----
  const [alarmEditor, setAlarmEditor] = useState(null);
  const [alarmWheelActive, setAlarmWheelActive] = useState(false);
  // sw182: alarm-editor keyboard avoidance — extra bottom
  // padding + focus scroll so the Label field clears the
  // keyboard like the other modal sheets.
  const alarmScrollRef = useRef(null);
  const keyboardHeight = useKeyboardHeight();
  const alarmSheetY = useRef(new Animated.Value(1000)).current;
  const alarmBackdropAnim = useRef(new Animated.Value(0)).current;
  const alarmClosingRef = useRef(false);
  const alarmOpenRef = useRef(false);
  const alarmEditorRef = useRef(null);
  useEffect(() => {
    alarmEditorRef.current = alarmEditor;
  }, [alarmEditor]);

  const openAddAlarm = useCallback(() => {
    alarmClosingRef.current = false;
    setAlarmEditor({
      mode: 'add',
      alarmId: null,
      hour: 7,
      minute: 0,
      period: 'AM',
      repeatDays: [false, false, false, false, false, false, false],
      label: 'Alarm',
      soundIdx: 0,
      snoozeOn: true,
      snoozeMinutes: SNOOZE_OPTIONS[0],
    });
  }, []);

  const openEditAlarm = useCallback((alarm) => {
    alarmClosingRef.current = false;
    setAlarmEditor({
      mode: 'edit',
      alarmId: alarm.id,
      hour: alarm.hour,
      minute: alarm.minute,
      period: alarm.period,
      repeatDays:
        Array.isArray(alarm.repeatDays) && alarm.repeatDays.length === 7
          ? alarm.repeatDays
          : derivedRepeatFromLabel(alarm.label),
      label: baseLabelFromLabel(alarm.label) || 'Alarm',
      soundIdx: typeof alarm.soundIdx === 'number' ? alarm.soundIdx : 0,
      snoozeOn: alarm.snoozeOn !== false,
      snoozeMinutes: snapSnoozeMinutes(alarm.snoozeMinutes),
    });
  }, []);

  // Entrance runs only on the null -> open transition (draft updates
  // from the wheels must not replay it).
  useEffect(() => {
    const isOpen = alarmEditor !== null;
    if (isOpen && !alarmOpenRef.current) {
      alarmSheetY.setValue(1000);
      alarmBackdropAnim.setValue(0);
      Animated.spring(alarmSheetY, {
        toValue: 0,
        stiffness: 170,
        damping: 26,
        mass: 0.9,
        useNativeDriver: true,
      }).start();
      Animated.timing(alarmBackdropAnim, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    }
    alarmOpenRef.current = isOpen;
  }, [alarmEditor, alarmSheetY, alarmBackdropAnim]);

  const closeAlarmEditor = useCallback(() => {
    if (alarmClosingRef.current) return;
    alarmClosingRef.current = true;
    // Leaving the editor must never keep the page carousel locked
    // (editor wheels used to seize the lock without releasing it).
    setPageDragLocked(false);
    setAlarmWheelActive(false);
    Animated.spring(alarmSheetY, {
      toValue: 1000,
      stiffness: 190,
      damping: 28,
      mass: 0.9,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setAlarmEditor(null);
        alarmOpenRef.current = false;
      } else {
        alarmClosingRef.current = false;
      }
    });
    Animated.timing(alarmBackdropAnim, {
      toValue: 0,
      duration: 180,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [alarmSheetY, alarmBackdropAnim]);

  // Swipe-down on the header dismisses (spring back if short).
  const alarmHeaderPanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gestureState) =>
          Math.abs(gestureState.dy) > 8 && Math.abs(gestureState.dy) > Math.abs(gestureState.dx),
        onPanResponderGrant: () => {
          alarmSheetY.stopAnimation();
        },
        onPanResponderMove: (_event, gestureState) => {
          alarmSheetY.setValue(Math.max(0, gestureState.dy));
        },
        onPanResponderRelease: (_event, gestureState) => {
          if (gestureState.dy > 90) {
            closeAlarmEditor();
          } else {
            Animated.spring(alarmSheetY, {
              toValue: 0,
              stiffness: 200,
              damping: 26,
              mass: 0.8,
              useNativeDriver: true,
            }).start();
          }
        },
        onPanResponderTerminate: () => {
          Animated.spring(alarmSheetY, {
            toValue: 0,
            stiffness: 200,
            damping: 26,
            mass: 0.8,
            useNativeDriver: true,
          }).start();
        },
      }),
    [alarmSheetY, closeAlarmEditor],
  );

  const updateAlarmDraft = useCallback((patch) => {
    setAlarmEditor((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  // Repeat-day drag-paint (like Add Event's date drag-select):
  // swiping across the day circles paints every day touched with
  // the toggled state of the day the swipe started on — grab an
  // off day and drag to switch a run on, grab a lit day and drag
  // to switch a run off. A plain tap still toggles just that day
  // via the circle's own onPress; this responder only claims
  // once the gesture is clearly a horizontal drag (which
  // terminates the child's press, so no double-toggle). Day
  // rects are cached from measureInWindow as the circles lay out.
  const alarmRepeatDaysRef = useRef(null);
  const dayRectsRef = useRef({});
  const dayPaintRef = useRef(null);
  const dayIndexAtX = (x) => {
    const rects = dayRectsRef.current;
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < 7; i += 1) {
      const r = rects[i];
      if (!r) continue;
      if (x >= r.x && x <= r.x + r.width) return i;
      const dist = Math.abs(x - (r.x + r.width / 2));
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    return best;
  };
  const paintRepeatDays = (from, to, value) => {
    const days = alarmRepeatDaysRef.current;
    if (!days) return;
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const next = days.map((day, i) => (i >= lo && i <= hi ? value : day));
    if (next.every((day, i) => day === days[i])) return;
    alarmRepeatDaysRef.current = next;
    updateAlarmDraft({ repeatDays: next });
  };
  const repeatDayRowPan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 8 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderGrant: (_event, gesture) => {
          const startIndex = dayIndexAtX(gesture.x0);
          const days = alarmRepeatDaysRef.current;
          if (startIndex < 0 || !days) return;
          const value = !days[startIndex];
          dayPaintRef.current = { startIndex, value };
          paintRepeatDays(startIndex, startIndex, value);
        },
        onPanResponderMove: (_event, gesture) => {
          const paint = dayPaintRef.current;
          if (!paint) return;
          const index = dayIndexAtX(gesture.moveX);
          if (index >= 0) paintRepeatDays(paint.startIndex, index, paint.value);
        },
        onPanResponderRelease: () => {
          dayPaintRef.current = null;
        },
        onPanResponderTerminate: () => {
          dayPaintRef.current = null;
        },
      }),
    // Refs + stable updateAlarmDraft only; safe to capture once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const saveAlarmEditor = async () => {
    unlockAlarmAudio(); // sw149: iOS gesture unlock (synchronous, pre-await)
    const draft = alarmEditorRef.current;
    if (!draft) return;
    const label = buildAlarmLabel(draft.label, draft.repeatDays);
    if (draft.mode === 'add') {
      setAlarms((prev) => [
        ...prev,
        {
          id: Date.now(),
          hour: draft.hour,
          minute: draft.minute,
          period: draft.period,
          label,
          on: false,
          notifId: null,
          notifIds: [],
          alarmKitId: null,
          repeatDays: draft.repeatDays,
          soundIdx: draft.soundIdx,
          snoozeOn: draft.snoozeOn,
          snoozeMinutes: draft.snoozeMinutes,
        },
      ]);
      closeAlarmEditor();
      return;
    }
    const existing = alarms.find((a) => a.id === draft.alarmId);
    if (!existing) {
      closeAlarmEditor();
      return;
    }
    let updated = {
      ...existing,
      hour: draft.hour,
      minute: draft.minute,
      period: draft.period,
      label,
      repeatDays: draft.repeatDays,
      soundIdx: draft.soundIdx,
      snoozeOn: draft.snoozeOn,
      snoozeMinutes: draft.snoozeMinutes,
    };
    if (existing.on) {
      await cancelAlarm(existing);
      const scheduled = await scheduleAlarm(updated);
      updated = {
        ...updated,
        notifIds: scheduled.ids,
        notifId: scheduled.ids[0] || null,
        alarmKitId: scheduled.alarmKitId ?? updated.alarmKitId ?? null,
      };
    }
    setAlarms((prev) => prev.map((a) => (a.id === draft.alarmId ? updated : a)));
    closeAlarmEditor();
  };

  const deleteAlarmFromSheet = async () => {
    const draft = alarmEditorRef.current;
    if (!draft || draft.mode !== 'edit') return;
    const existing = alarms.find((a) => a.id === draft.alarmId);
    if (existing?.on) await cancelAlarm(existing);
    setAlarms((prev) => prev.filter((a) => a.id !== draft.alarmId));
    closeAlarmEditor();
  };

  const renderAlarmEditorSheet = () => {
    const draft = alarmEditor;
    if (!draft) return null;
    alarmRepeatDaysRef.current = draft.repeatDays;
    const isEdit = draft.mode === 'edit';
    return (
      <Modal visible transparent animationType="none" onRequestClose={closeAlarmEditor} statusBarTranslucent>
        <View style={styles.alarmEditorRoot}>
          <Animated.View style={[styles.alarmEditorBackdrop, { opacity: alarmBackdropAnim }]}>
            <Pressable
              style={{ flex: 1 }}
              onPress={closeAlarmEditor}
              accessibilityRole="button"
              accessibilityLabel="Dismiss alarm editor"
            />
          </Animated.View>
          <Animated.View
            style={[styles.alarmEditorSheet, { transform: [{ translateY: alarmSheetY }] }]}
          >
            <View style={styles.alarmEditorHeader} {...alarmHeaderPanResponder.panHandlers}>
              <Pressable
                onPress={closeAlarmEditor}
                accessibilityRole="button"
                accessibilityLabel="Close alarm editor"
                style={styles.alarmEditorIconBtn}
              >
                <Ionicons name="close" size={20} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.alarmEditorTitle}>{isEdit ? 'Edit Alarm' : 'Add Alarm'}</Text>
              <Pressable
                onPress={saveAlarmEditor}
                accessibilityRole="button"
                accessibilityLabel="Save alarm"
                style={styles.alarmEditorSaveBtn}
              >
                <Ionicons name="checkmark" size={22} color="#FFFFFF" />
              </Pressable>
            </View>
            <ScrollView
              ref={alarmScrollRef}
              style={styles.alarmEditorScroll}
              contentContainerStyle={[styles.alarmEditorContent, { paddingBottom: insets.bottom + 24 + keyboardHeight }]}
              showsVerticalScrollIndicator={false}
              bounces={false}
              scrollEnabled={!alarmWheelActive}
            >
              <View style={styles.alarmWheelWrap}>
                <View style={styles.alarmWheelPill} pointerEvents="none" />
                <View style={styles.wheelRow}>
                  <WheelColumn count={12} value={draft.hour - 1} labelOffset={1} unit="" unitBoxW={10} centerColor="#FFFFFF" sideColor="#8E8E93" onInteractionChange={setAlarmWheelActive} onChange={(v) => updateAlarmDraft({ hour: v + 1 })} />
                  <WheelColumn count={60} value={draft.minute} pad unit="" unitBoxW={10} centerColor="#FFFFFF" sideColor="#8E8E93" onInteractionChange={setAlarmWheelActive} onChange={(v) => updateAlarmDraft({ minute: v })} />
                  <WheelColumn count={2} clamp value={draft.period === 'PM' ? 1 : 0} labels={['AM', 'PM']} unit="" unitBoxW={0} slotW={60} centerColor="#FFFFFF" sideColor="#8E8E93" onInteractionChange={setAlarmWheelActive} onChange={(v) => updateAlarmDraft({ period: v === 1 ? 'PM' : 'AM' })} />
                </View>
                <LinearGradient colors={['#000000', 'transparent']} style={styles.wheelFadeTop} pointerEvents="none" />
                <LinearGradient colors={['transparent', '#000000']} style={styles.wheelFadeBottom} pointerEvents="none" />
              </View>
              <View style={styles.alarmCard}>
                <View style={styles.alarmCardHeaderRow}>
                  <Text style={styles.alarmCardLabel}>Repeat</Text>
                  <Text style={styles.alarmCardValue}>{repeatSummary(draft.repeatDays)}</Text>
                </View>
                <View style={styles.alarmDivider} />
                <View style={styles.alarmDayRow} {...repeatDayRowPan.panHandlers}>
                  {WEEKDAY_LETTERS.map((letter, index) => {
                    const selected = draft.repeatDays[index];
                    return (
                      <Pressable
                        key={index}
                        ref={(node) => {
                          if (node) {
                            node.measureInWindow?.((x, y, width, height) => {
                              if (width > 0 && height > 0) {
                                dayRectsRef.current[index] = { x, y, width, height };
                              }
                            });
                          }
                        }}
                        onPress={() =>
                          updateAlarmDraft({
                            repeatDays: draft.repeatDays.map((d, i) => (i === index ? !d : d)),
                          })
                        }
                        accessibilityRole="button"
                        accessibilityLabel={`Repeat ${WEEKDAY_FULL[index]}`}
                        accessibilityState={{ selected }}
                        style={[styles.alarmDayToggle, selected ? styles.alarmDayToggleSelected : null]}
                      >
                        <Text style={styles.alarmDayText}>{letter}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              <View style={styles.alarmCard}>
                <View style={styles.alarmSettingRow}>
                  <Text style={styles.alarmCardLabel}>Label</Text>
                  <TextInput
                    value={draft.label}
                    onChangeText={(text) => updateAlarmDraft({ label: text })}
                    onFocus={(event) => {
                      placeCursorAtEnd(event, draft.label);
                      scrollToFocusedInput(alarmScrollRef, event, 'center');
                    }}
                    style={styles.alarmLabelInput}
                    placeholder="Alarm"
                    placeholderTextColor="#8E8E93"
                    returnKeyType="done"
                    maxLength={40}
                  />
                </View>
                <View style={styles.alarmDivider} />
                <Pressable
                  onPress={() => { const next = ((draft.soundIdx || 0) + 1) % ALARM_SOUNDS.length; updateAlarmDraft({ soundIdx: next }); previewAlarmSound(ALARM_SOUNDS[next]); }}
                  accessibilityRole="button"
                  accessibilityLabel="Alarm sound"
                  style={styles.alarmSettingRow}
                >
                  <Text style={styles.alarmCardLabel}>Sound</Text>
                  <View style={styles.alarmSoundValue}>
                    <Text style={styles.alarmCardValue} numberOfLines={1}>
                      {ALARM_SOUNDS[draft.soundIdx] || ALARM_SOUNDS[0]}
                    </Text>
                    <Ionicons name="chevron-forward" size={18} color="#8E8E93" />
                  </View>
                </Pressable>
                <View style={styles.alarmDivider} />
                <View style={styles.alarmSettingRow}>
                  <Text style={styles.alarmCardLabel}>Snooze</Text>
                  <SwitchToggle
                    on={draft.snoozeOn}
                    onPress={() => updateAlarmDraft({ snoozeOn: !draft.snoozeOn })}
                    accessibilityLabel="Snooze"
                    styles={styles}
                    onStyle={styles.alarmSnoozeTrackOn}
                  />
                </View>
                <View style={styles.alarmDivider} />
                <Pressable
                  onPress={() => {
                    if (!draft.snoozeOn) return;
                    const idx = SNOOZE_OPTIONS.indexOf(draft.snoozeMinutes);
                    updateAlarmDraft({
                      snoozeMinutes: SNOOZE_OPTIONS[(idx + 1) % SNOOZE_OPTIONS.length] || SNOOZE_OPTIONS[0],
                    });
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Snooze duration"
                  style={styles.alarmSettingRow}
                >
                  <Text style={styles.alarmCardLabel}>Snooze Duration</Text>
                  <Text style={[styles.alarmSnoozeValue, !draft.snoozeOn ? styles.alarmSnoozeValueDim : null]}>
                    {draft.snoozeMinutes} min
                  </Text>
                </Pressable>
              </View>
              {isEdit ? (
                <Pressable
                  onPress={deleteAlarmFromSheet}
                  accessibilityRole="button"
                  accessibilityLabel="Delete alarm"
                  style={styles.alarmDeleteBtn}
                >
                  <DangerGlossFill />
                  <Text style={styles.alarmDeleteText}>Delete Alarm</Text>
                </Pressable>
              ) : null}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>
    );
  };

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
          isOpen={swipeDeleteId === `alarm-${alarm.id}`}
          deleteButton={(
            <Pressable
              onPress={() => {
                cancelAlarm(alarm).catch(() => {});
                setAlarms((prev) => prev.filter((a) => a.id !== alarm.id));
              }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Delete alarm ${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period}`}
              style={styles.swipeUnderlayHit}
            >
              <DangerGlossFill />
              <Ionicons name="trash" size={20} color="#FFFFFF" />
            </Pressable>
          )}
        >
          <Pressable
            style={styles.rowMain}
            delayLongPress={200}
            onLongPress={() => revealSwipeDelete(`alarm-${alarm.id}`)}
            onPressIn={() => {
              alarmPressRef.current = { id: `alarm-${alarm.id}`, t: Date.now() };
            }}
            onPress={() => {
              const rid = `alarm-${alarm.id}`;
              if (swipeDeleteId === rid) {
                // The same press-and-hold (>=0.2s) just revealed
                // the strip: its release must not hide it again.
                if (alarmPressRef.current.id === rid && Date.now() - alarmPressRef.current.t >= 200) return;
                hideSwipeDelete(rid);
              } else openEditAlarm(alarm);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Edit alarm ${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period}`}
          >
            <View style={styles.timeRow}>
              <Text style={[styles.bigTime, alarm.on && styles.bigTimeOn]}>
                {alarm.hour}:{String(alarm.minute).padStart(2, '0')}
              </Text>
              <Text style={[styles.period, alarm.on && styles.bigTimeOn]}>{alarm.period}</Text>
            </View>
            <Text style={styles.rowLabel} numberOfLines={1}>{baseLabelFromLabel(alarm.label)}</Text>
          </Pressable>
          {editing ? renderDeleteButton(() => { cancelAlarm(alarm).catch(() => {}); setAlarms((prev) => prev.filter((a) => a.id !== alarm.id)); }, `Delete alarm ${alarm.hour}:${String(alarm.minute).padStart(2, '0')} ${alarm.period}`) : (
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

  const showEdit = tab.id === 'alarms' || tab.id === 'timers';

  return (
    <View style={styles.root}>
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

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        bounces={false}
        scrollEnabled={!wheelActive}
      >
        {tab.id === 'alarms' ? renderAlarms() : null}
        {tab.id === 'stopwatch' ? renderStopwatch() : null}
        {tab.id === 'timers' ? renderTimers() : null}
      </ScrollView>

      <Pressable
        onPress={openAddAlarm}
        accessibilityRole="button"
        accessibilityLabel="Add"
        style={[styles.addTimerButton, { bottom: insets.bottom + 88 }]}
      >
        <AccentGlossFill />
        <Ionicons name="add" size={32} color={palette.onAccent} />
      </Pressable>

      <View
        ref={tabBarRef}
        {...bottomPillPanResponder.panHandlers}
        style={[styles.tabBar, { bottom: insets.bottom + 10 }]}
        onLayout={(event) => {
          setBarWidth(event.nativeEvent.layout.width);
          // Bar's left edge WITHIN the Timer page (constant):
          // when the pill is touchable the page sits at the
          // window's left, so pageX - layout.x is bar-relative.
          // (measureInWindow at mount measured the off-screen
          // slot position ~2 pages right - wrong by a mile.)
          barLeftRef.current = event.nativeEvent.layout.x;
        }}
        onTouchStartCapture={(event) => {
          // Contain the gesture to the pill bar from the first
          // touch: while locked the outer pager declines, so a
          // swipe here can only ever switch sub-tabs, never page
          // away to Tasks. Also record the exact bar-relative
          // start X for the release tap-fallback.
          setPageDragLocked(true);
          const t =
            (event.nativeEvent && event.nativeEvent.touches && event.nativeEvent.touches[0]) ||
            event.nativeEvent;
          if (t && t.pageX != null) {
            tapStartXRef.current = t.pageX - barLeftRef.current;
          }
        }}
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
              <Ionicons name={option.icon} size={30} color={selected ? palette.accentText : palette.textDim} />
              <Text style={[styles.tabLabel, selected ? styles.tabLabelSelected : null]} numberOfLines={1}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {renderAlarmEditorSheet()}
    </View>
  );
}

function createStyles(palette) {
  return StyleSheet.create({
  root: {
    flex: 1,
  },
  editButton: {
    height: 36,
    paddingHorizontal: 16,
    borderRadius: 18,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    // sw179: docked to the right edge (no toolbar container).
    alignSelf: 'flex-end',
    marginTop: 2,
    marginBottom: 6,
    marginRight: 4,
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
    fontWeight: '400',
    color: '#8E8E93',
  },
  bigTimeOn: {
    color: palette.text,
  },
  period: {
    fontSize: 26,
    fontWeight: '500',
    color: '#8E8E93',
    marginLeft: 5,
  },
  rowLabel: {
    fontSize: 16,
    color: palette.textDim,
    marginTop: 1,
  },
  deleteButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: RED,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  // Red delete strip revealed underneath a row as it pulls left
  // (hold 0.2s, then swipe); the opaque content slides over it.
  swipeUnderlay: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: SWIPE_REVEAL_W,
    backgroundColor: RED,
    justifyContent: 'center',
  },
  swipeUnderlayHit: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swipeContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: palette.bg,
    paddingVertical: 12,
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
  stopwatchBtnDisabled: {
    opacity: 0.45,
  },
  stopwatchBtnDisabledText: {
    color: palette.textDim,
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
  addTimerButton: {
    position: 'absolute',
    right: 16,
    bottom: 88,
    width: 68,
    height: 68,
    borderRadius: 34,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.fab,
  },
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
  // Timers drum wheel + controls (iOS Clock Timers tab).
  wheelWrap: {
    position: 'relative',
    marginTop: 8,
    marginBottom: 8,
    // Clip scrolled numbers to the picker area.
    overflow: 'hidden',
  },
  wheelPill: {
    position: 'absolute',
    left: 6,
    right: 6,
    // Centred on the middle row (WHEEL_H/2 = 90): slim rounded bar.
    top: 70,
    height: 40,
    borderRadius: 12,
  },
  wheelRow: {
    flexDirection: 'row',
  },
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
  timerStatus: {
    textAlign: 'center',
    fontSize: 15,
    color: palette.textDim,
    marginTop: 2,
  },
  timerButtonsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginTop: 14,
  },
  timerCircleBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: palette.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timerPlayBtn: {
    backgroundColor: palette === paletteLight ? '#DDF3E7' : '#0C3B21',
  },
  timerCard: {
    marginTop: 22,
    borderRadius: 16,
    backgroundColor: palette.surface2,
    paddingHorizontal: 16,
  },
  timerCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
  },
  timerCardLabel: {
    fontSize: 17,
    color: palette.text,
  },
  timerCardInput: {
    fontSize: 17,
    color: palette.textDim,
    textAlign: 'right',
    flex: 1,
    marginLeft: 16,
    paddingVertical: 10,
  },
  timerCardValue: {
    fontSize: 17,
    color: palette.textDim,
  },
  timerSoundValue: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginLeft: 16,
  },
  timerCardDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.separator,
  },
  recentsTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: palette.text,
    marginTop: 26,
    marginBottom: 4,
  },
  noRecents: {
    fontSize: 15,
    color: palette.textDim,
    paddingVertical: 12,
  },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: palette.separator,
  },
  recentTexts: {
    flex: 1,
  },
  recentTime: {
    fontSize: 44,
    fontWeight: '300',
    color: palette.textDim,
    lineHeight: 50,
  },
  recentTimeActive: {
    color: palette.text,
  },
  recentSub: {
    fontSize: 15,
    color: palette.textDim,
    marginTop: 2,
  },
  recentPlayBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: palette === paletteLight ? '#DDF3E7' : '#0C3B21',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  recentDeleteBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
    overflow: 'hidden',
  },
  // Add/Edit Alarm slide-up sheet (dark, iOS Clock style).
  alarmEditorRoot: {
    flex: 1,
  },
  alarmEditorBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
  },
  alarmEditorSheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '92%',
    backgroundColor: '#000000',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: 'hidden',
  },
  alarmEditorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#1C1C1E',
  },
  alarmEditorIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#2C2C2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alarmEditorTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  alarmEditorSaveBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alarmEditorScroll: {
    flexShrink: 1,
  },
  alarmEditorContent: {
    paddingHorizontal: 16,
    paddingTop: 10,
  },
  alarmWheelWrap: {
    position: 'relative',
    marginTop: 2,
    marginBottom: 14,
    overflow: 'hidden',
  },
  alarmWheelPill: {
    position: 'absolute',
    left: 12,
    right: 12,
    top: 70,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#2C2C2E',
  },
  alarmCard: {
    backgroundColor: '#1C1C1E',
    borderRadius: 16,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  alarmCardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 50,
  },
  alarmCardLabel: {
    fontSize: 16,
    color: '#FFFFFF',
  },
  alarmCardValue: {
    fontSize: 16,
    color: '#8E8E93',
  },
  alarmDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  alarmDayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  alarmDayToggle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#2C2C2E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  alarmDayToggleSelected: {
    // Same blue as the editor's top-right save tick.
    backgroundColor: '#2563EB',
  },
  alarmDayText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  alarmSettingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
  },
  alarmLabelInput: {
    flex: 1,
    marginLeft: 16,
    textAlign: 'right',
    fontSize: 16,
    color: '#8E8E93',
    paddingVertical: 10,
  },
  alarmSoundValue: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    marginLeft: 16,
  },
  alarmSnoozeValue: {
    fontSize: 16,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  alarmSnoozeValueDim: {
    color: '#6E6E73',
  },
  alarmSnoozeTrackOn: {
    backgroundColor: '#1E40AF',
  },
  alarmDeleteBtn: {
    borderRadius: 16,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
    overflow: 'hidden',
  },
  alarmDeleteText: {
    fontSize: 17,
    color: '#FFFFFF',
  },
  });
}

const stylesDark = createStyles(palette);
const stylesLight = createStyles(paletteLight);
