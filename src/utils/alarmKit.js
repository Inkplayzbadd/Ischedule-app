// Local notifications bridge: timers and clock alarms schedule
// standard iOS local notifications via
// @capacitor/local-notifications (window.Capacitor.Plugins.
// LocalNotifications) inside a Capacitor shell. The plugin is
// EXCLUSIVE there - no expo-notifications fallback (callers treat
// any non-null bridge result, including 'capacitor-failed', as
// handled). Outside Capacitor the bridge resolves null and
// callers fall back to expo-notifications.

export function makeUuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = (Math.random() * 16) | 0;
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getLocalNotificationsPlugin() {
  try {
    if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.LocalNotifications) {
      return window.Capacitor.Plugins.LocalNotifications;
    }
  } catch (e) {}
  return null;
}

// Deterministic positive int32 id for a string key (Capacitor
// notification ids must be int32 numbers). Same key -> same id,
// so cancels derive the id without storing it.
export function numericIdForKey(key) {
  const s = String(key || 'timer');
  let h = 5381;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  const n = Math.abs(h) % 2147483647;
  return n === 0 ? 1 : n;
}

// Notification permission status for the Settings row. Without
// `request` this only checks (never prompts); with it, requests
// (surfacing the system prompt when undetermined).
export async function getLocalNotificationStatus(request = false) {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin) return { linked: false, permission: 'unavailable' };
  try {
    const res =
      request || typeof plugin.checkPermissions !== 'function'
        ? await plugin.requestPermissions()
        : await plugin.checkPermissions();
    return { linked: true, permission: res?.receive || 'prompt' };
  } catch (e) {
    return { linked: true, permission: 'error' };
  }
}

// Notification-tap routing: tapping a scheduled local
// notification while the app is closed/backgrounded delivers
// 'localNotificationActionPerformed' (retained by the plugin
// until a listener attaches, so cold-start taps still arrive).
// The registered handler routes on the notification's `extra`
// payload ({kind:'alarm'|'timer', ...}) attached at schedule time.
let tapHandler = null;
let tapListenerRegistered = false;
export function onLocalNotificationTap(handler) {
  tapHandler = handler;
  const plugin = getLocalNotificationsPlugin();
  if (plugin && !tapListenerRegistered && typeof plugin.addListener === 'function') {
    tapListenerRegistered = true;
    try {
      const p = plugin.addListener('localNotificationActionPerformed', (evt) => {
        try {
          tapHandler && tapHandler(evt);
        } catch (e) {}
      });
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          tapListenerRegistered = false;
        });
      }
    } catch (e) {
      tapListenerRegistered = false;
    }
  }
  return () => {
    if (tapHandler === handler) tapHandler = null;
  };
}

// True when at least one expected id is in the system pending
// list, false when the pending list positively lacks all of
// them, null when pending state cannot be read (callers treat
// null as OK - never fail a schedule on a verification error).
async function anyPending(plugin, expectedIds) {
  try {
    if (typeof plugin.getPending !== 'function') return null;
    const res = await plugin.getPending();
    const pending = new Set((res?.notifications || []).map((n) => Number(n.id)));
    return expectedIds.some((id) => pending.has(Number(id)));
  } catch (e) {
    return null;
  }
}

// Schedules one local notification `seconds` from now. Returns
// the key on success, 'capacitor-failed' when the plugin is
// present but permission/scheduling failed (handled - no
// fallback), or null when no Capacitor plugin exists.
export async function scheduleLocalNotification({ key, title, body, seconds, extra }) {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin) return null;
  const useKey = key || `timer-${Date.now()}`;
  try {
    const perm = await plugin.requestPermissions();
    if (perm?.receive !== 'granted') {
      console.warn('[LocalNotifications] permission not granted:', perm?.receive);
      return 'capacitor-failed';
    }
    const expectedId = numericIdForKey(useKey);
    await plugin.schedule({
      notifications: [
        {
          id: expectedId,
          title: title || 'Timer',
          body: body || 'Time is up!',
          schedule: {
            at: new Date(Date.now() + Math.max(1, Math.round(seconds)) * 1000),
            allowWhileIdle: true,
          },
          sound: 'default',
          ...(extra ? { extra } : {}),
        },
      ],
    });
    // Confirm the request actually landed in the system pending
    // list - that list is what iOS presents from when the screen
    // is locked or the app is closed/backgrounded.
    const pending = await anyPending(plugin, [expectedId]);
    if (pending === false) {
      console.warn('[LocalNotifications] scheduled id not pending:', expectedId);
      return 'capacitor-failed';
    }
    return useKey;
  } catch (err) {
    console.warn('[LocalNotifications] schedule failed:', err?.message || err);
    return 'capacitor-failed';
  }
}

export async function cancelLocalNotification(key) {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin || !key || key === 'capacitor-failed') return;
  try {
    // Base id (one-shot alarms/timers/snoozes) plus every possible
    // weekly-repeat id for this key, so cancelling an alarm clears
    // its whole repeating set regardless of current repeat days.
    const ids = [
      numericIdForKey(key),
      ...[1, 2, 3, 4, 5, 6, 7].map((w) => numericIdForKey(`${key}-w${w}`)),
    ];
    await plugin.cancel({ notifications: ids.map((id) => ({ id })) });
  } catch (e) {
    // Already fired or gone; nothing to cancel.
  }
}

// Schedules weekly-repeating notifications (one per weekday spec:
// { weekday: 1-7 (1 = Sunday), hour, minute }). On iOS the plugin
// turns schedule.on into a repeating calendar trigger, so the
// alarm rings every week indefinitely until cancelled - the same
// guarantee the expo path gets from weekly triggers. Returns the
// base key on success (per-weekday ids derive from it), or
// 'capacitor-failed' / null as in scheduleLocalNotification.
// After scheduling, the weekly ids are verified against the
// system pending list; if none landed, falls back to a one-shot
// at fallbackSeconds (next occurrence) so the alarm still rings
// as a notification at least once.
export async function scheduleRepeatingLocalNotifications({ key, title, body, specs, fallbackSeconds, extra }) {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin) return null;
  if (!Array.isArray(specs) || specs.length === 0) return 'capacitor-failed';
  const useKey = key || `alarm-${Date.now()}`;
  try {
    const perm = await plugin.requestPermissions();
    if (perm?.receive !== 'granted') {
      console.warn('[LocalNotifications] permission not granted:', perm?.receive);
      return 'capacitor-failed';
    }
    await plugin.schedule({
      notifications: specs.map((spec) => ({
        id: numericIdForKey(`${useKey}-w${spec.weekday}`),
        title: title || 'Alarm',
        body: body || 'Alarm ringing now',
        sound: 'default',
        ...(extra ? { extra } : {}),
        schedule: {
          on: { weekday: spec.weekday, hour: spec.hour, minute: spec.minute },
          repeats: true,
          allowWhileIdle: true,
        },
      })),
    });
    const expectedIds = specs.map((spec) => numericIdForKey(`${useKey}-w${spec.weekday}`));
    const pending = await anyPending(plugin, expectedIds);
    if (pending === false) {
      console.warn('[LocalNotifications] weekly ids not pending:', expectedIds);
      if (fallbackSeconds && fallbackSeconds > 0) {
        return scheduleLocalNotification({
          key: useKey,
          title: title || 'Alarm',
          body: body || 'Alarm ringing now',
          seconds: fallbackSeconds,
          extra,
        });
      }
      return 'capacitor-failed';
    }
    return useKey;
  } catch (err) {
    console.warn('[LocalNotifications] repeating schedule failed:', err?.message || err);
    return 'capacitor-failed';
  }
}

// Timer/alarm bridge used by TimerPage. Resolves to the scheduling key, or
// 'capacitor-failed' (plugin present but failed), or null (no
// Capacitor plugin - caller falls back).
export async function startTimerBridge({ seconds, label, key, body, extra }) {
  return scheduleLocalNotification({
    key: key || `timer-${Date.now()}`,
    title: label || 'Timer',
    body: body || 'Time is up!',
    seconds,
    extra,
  });
}

export async function cancelTimerBridge(key) {
  await cancelLocalNotification(key);
}

// App.js snooze path (fixed-timestamp one-shot): schedules via LocalNotifications when available.
export async function scheduleSnoozeNotification({ id, fixedTimestampMs, title, extra }) {
  if (!fixedTimestampMs) return null;
  const seconds = Math.max(1, Math.round((fixedTimestampMs - Date.now()) / 1000));
  return scheduleLocalNotification({
    key: id || `snooze-${Date.now()}`,
    title: title || 'Alarm',
    body: 'Time is up!',
    seconds,
    extra,
  });
}

// Synthesized Web Audio alarm chime. Loops while the app is on
// screen until stopAlarmChime() is called; scheduled
// notifications carry their own sound when backgrounded.
let audioCtx = null;
let chimeLoop = null;
let chimeGain = null;
let chimeLabel = null;
const chimeListeners = new Set();

function getAudioContext() {
  const AC =
    typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
  if (!AC) return null;
  audioCtx = audioCtx || new AC();
  if (audioCtx.state !== 'running') audioCtx.resume()?.catch?.(() => {});
  return audioCtx;
}

// iOS only lets audio start from a user gesture, so unlock the
// context on taps before any alarm is due.
if (typeof window !== 'undefined' && window.addEventListener) {
  const unlock = () => {
    try {
      getAudioContext();
    } catch (e) {}
  };
  window.addEventListener('touchend', unlock, true);
  window.addEventListener('click', unlock, true);
}

function playBurst() {
  try {
    const ctx = getAudioContext();
    if (!ctx || !chimeGain) return;
    const t0 = ctx.currentTime + 0.01;
    [0, 0.28, 0.56].forEach((off, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 2 ? 1175 : 880;
      gain.gain.setValueAtTime(0.0001, t0 + off);
      gain.gain.exponentialRampToValueAtTime(0.22, t0 + off + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.24);
      osc.connect(gain);
      gain.connect(chimeGain);
      osc.start(t0 + off);
      osc.stop(t0 + off + 0.26);
    });
  } catch (e) {
    // Audio unavailable; the dismiss prompt still shows.
  }
}

function silence() {
  if (chimeLoop) clearInterval(chimeLoop);
  chimeLoop = null;
  try {
    chimeGain?.disconnect();
  } catch (e) {}
  chimeGain = null;
}

export function startAlarmChime(label) {
  silence();
  chimeLabel = label || 'Alarm';
  try {
    const ctx = getAudioContext();
    if (ctx) {
      chimeGain = ctx.createGain();
      chimeGain.connect(ctx.destination);
    }
  } catch (e) {}
  playBurst();
  chimeLoop = setInterval(playBurst, 1400);
  chimeListeners.forEach((fn) => fn(chimeLabel));
}

export function stopAlarmChime() {
  silence();
  chimeLabel = null;
  chimeListeners.forEach((fn) => fn(null));
}

export function subscribeAlarmChime(fn) {
  chimeListeners.add(fn);
  fn(chimeLabel);
  return () => chimeListeners.delete(fn);
}
