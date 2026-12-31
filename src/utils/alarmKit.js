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
// Timer start/stop goes native-first. Inside a Capacitor shell
// (window.Capacitor.Plugins.AlarmKitPlugin present) the native
// plugin owns timers EXCLUSIVELY: startTimer({ seconds, label })
// on start, cancelTimer() on stop, and callers must not fall back
// to expo-notifications/web notifications (the 'capacitor' /
// 'capacitor-failed' results exist to signal exactly that).
// Outside a Capacitor shell the Expo AlarmKit module schedules
// the same countdown as a one-shot fixed-timestamp alarm, and
// only when no native bridge answers does the caller fall back
// to a scheduled local notification. (No browser Notification
// API is used anywhere.)
export function getCapacitorAlarmKitPlugin() {
  try {
    if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.AlarmKitPlugin) {
      return window.Capacitor.Plugins.AlarmKitPlugin;
    }
  } catch (e) {}
  return null;
}

export async function startTimerBridge({ seconds, label, alertOnError = true }) {
  const plugin = getCapacitorAlarmKitPlugin();
  if (plugin) {
    // Running inside a Capacitor shell: the native AlarmKitPlugin
    // owns timers AND clock alarms exclusively. Never fall back to
    // expo-notifications or web notifications here, even if the
    // call fails - surface the native rejection on screen instead.
    try {
      const res = await plugin.startTimer({ seconds, label: label || 'Timer' });
      if (alertOnError) {
        try {
          alert('AlarmKit Result: ' + JSON.stringify(res));
        } catch (e) {}
      }
      return 'capacitor';
    } catch (err) {
      console.warn('[AlarmKit] Capacitor startTimer failed:', err?.message || err);
      if (alertOnError) {
        try {
          alert('AlarmKit Error: ' + (err?.message || JSON.stringify(err)));
        } catch (e) {}
      }
      return 'capacitor-failed';
    }
  }
  // Diagnostic (sw123): no Capacitor plugin on this platform.
  if (alertOnError) {
    try {
      alert('AlarmKitPlugin missing from Capacitor bridge');
    } catch (e) {}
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
  if (alarmKitId && !String(alarmKitId).startsWith('capacitor')) {
    await cancelAlarmKitAlarm(alarmKitId);
  }
}

// Diagnostics for the Main Settings status row. Without
// requestAuth this never prompts: linked = native module in the
// build, available = iOS 26+ runtime. With requestAuth it also
// resolves the live authorization state (prompting the system
// permission dialog only when undetermined) - call that from an
// explicit user tap, e.g. the settings row.
export async function getAlarmKitStatus(requestAuth = false) {
  // Capacitor shell: the native AlarmKitPlugin is the source of
  // truth - present means available/active, no Expo module needed.
  if (getCapacitorAlarmKitPlugin()) {
    return { linked: true, available: true, authorization: 'authorized', viaCapacitor: true };
  }
  const mod = getAlarmKitModule();
  if (!mod) return { linked: false, available: false, authorization: 'unavailable' };
  const available = await isAlarmKitAvailable();
  if (!available) return { linked: true, available: false, authorization: 'unavailable' };
  if (!requestAuth) return { linked: true, available: true, authorization: 'unknown' };
  try {
    const authorization = await mod.requestAuthorization();
    return { linked: true, available: true, authorization };
  } catch (e) {
    return { linked: true, available: true, authorization: 'error' };
  }
}
