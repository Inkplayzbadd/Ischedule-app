import { Platform } from 'react-native';

// AlarmKit (iOS 26+) bridge. On iOS 26+ alarm scheduling prefers a
// real system AlarmKit alarm — full-screen alert that rings
// through Silent mode and Focus and survives force-quit/reboot.
// Everywhere else (older iOS, Android, web, or a build without
// the native module) this resolves null/false and callers fall
// back to scheduled local notifications.
let cachedModule = null;
let moduleLookupDone = false;
let cachedAvailable = null;

export function getAlarmKitModule() {
  if (Platform.OS !== 'ios') return null;
  if (!moduleLookupDone) {
    moduleLookupDone = true;
    try {
      // eslint-disable-next-line global-require
      cachedModule = require('expo-modules-core').requireNativeModule('ExpoAlarmKit');
    } catch (e) {
      cachedModule = null;
    }
  }
  return cachedModule || null;
}

export function makeUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function isAlarmKitAvailable() {
  const mod = getAlarmKitModule();
  if (!mod) return false;
  if (cachedAvailable !== null) return cachedAvailable;
  try {
    cachedAvailable = !!(await mod.isAvailable());
  } catch (e) {
    cachedAvailable = false;
  }
  return cachedAvailable;
}

// Schedules an AlarmKit alarm; resolves to its UUID string on
// success, or null when unavailable / not authorized / failed
// (callers then fall back to local notifications). Pass
// fixedTimestampMs for an exact one-shot instant (snooze);
// otherwise hour24/minute + weekdays (1=Sunday..7=Saturday,
// empty = next occurrence of that time).
export async function scheduleAlarmKitAlarm({
  id,
  hour24,
  minute,
  weekdays,
  title,
  fixedTimestampMs,
}) {
  const mod = getAlarmKitModule();
  if (!mod) return null;
  try {
    if (!(await isAlarmKitAvailable())) return null;
    const auth = await mod.requestAuthorization();
    if (auth !== 'authorized') return null;
    const alarmKitId = id || makeUuid();
    if (id) {
      // Rescheduling an existing alarm id: cancel first so a
      // duplicate-id rejection from AlarmKit can't fail the
      // reschedule (callers normally cancel already, belt-and-braces).
      try {
        await mod.cancelAlarm(alarmKitId);
      } catch (e) {}
    }
    const result = await mod.scheduleAlarm({
      id: alarmKitId,
      hour: hour24,
      minute,
      weekdays: weekdays || [],
      title: title || 'Alarm',
      fixedTimestampMs: fixedTimestampMs || 0,
    });
    return result || alarmKitId;
  } catch (e) {
    // Surface why AlarmKit didn't engage (missing module in build,
    // authorization, duplicate id, …) instead of failing silently;
    // the caller still falls back to a local notification.
    console.warn('[AlarmKit] schedule failed:', e?.message || e);
    return null;
  }
}

export async function cancelAlarmKitAlarm(alarmKitId) {
  const mod = getAlarmKitModule();
  if (!mod || !alarmKitId) return;
  try {
    await mod.cancelAlarm(alarmKitId);
  } catch (e) {
    // Already fired or gone; nothing to cancel.
  }
}

// ---- countdown-timer bridge ----
// Timer start/stop goes native-first: if the app ever runs inside
// a Capacitor shell, its AlarmKitPlugin is used exactly as
// specified (startTimer({ seconds, label }) / cancelTimer());
// otherwise the Expo AlarmKit module schedules the same thing as
// a one-shot fixed-timestamp alarm. Resolves null when neither
// bridge is available so callers fall back to scheduled local
// notifications. (No browser Notification API is used anywhere.)
export function getCapacitorAlarmKitPlugin() {
  try {
    if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.AlarmKitPlugin) {
      return window.Capacitor.Plugins.AlarmKitPlugin;
    }
  } catch (e) {}
  return null;
}

export async function startTimerBridge({ seconds, label }) {
  const plugin = getCapacitorAlarmKitPlugin();
  if (plugin?.startTimer) {
    try {
      await plugin.startTimer({ seconds, label: label || 'Timer' });
      return 'capacitor';
    } catch (e) {
      console.warn('[AlarmKit] Capacitor startTimer failed:', e?.message || e);
      // fall through to the Expo module below
    }
  }
  const mod = getAlarmKitModule();
  if (!mod) return null;
  try {
    if (!(await isAlarmKitAvailable())) return null;
    const auth = await mod.requestAuthorization();
    if (auth !== 'authorized') return null;
    const alarmKitId = makeUuid();
    const result = await mod.scheduleAlarm({
      id: alarmKitId,
      hour: 0,
      minute: 0,
      weekdays: [],
      title: label || 'Timer',
      fixedTimestampMs: Date.now() + Math.max(1, Math.round(seconds)) * 1000,
    });
    return result || alarmKitId;
  } catch (e) {
    console.warn('[AlarmKit] timer schedule failed:', e?.message || e);
    return null;
  }
}

export async function cancelTimerBridge(alarmKitId) {
  const plugin = getCapacitorAlarmKitPlugin();
  if (plugin?.cancelTimer) {
    try {
      await plugin.cancelTimer();
    } catch (e) {}
    return;
  }
  if (alarmKitId && alarmKitId !== 'capacitor') {
    await cancelAlarmKitAlarm(alarmKitId);
  }
}
