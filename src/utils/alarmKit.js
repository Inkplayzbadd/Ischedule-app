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

// Notification ids handed to the plugin must be positive 32-bit
// ints: Capacitor's iOS plugin drops requests whose id
// overflows a signed 32-bit int (e.g. a raw Date.now()). Fresh
// schedules therefore use random ids in [1, 2000000000] and
// rely on stored id sets (returned to callers, persisted by
// TimerPage, and carried in each notification's `extra`) for
// cancels. Deterministic derivation (numericIdForKey below)
// remains only to clear schedules pending from older builds.
export function randomNotificationId() {
  return Math.floor(Math.random() * 2000000000) + 1;
}

function freshBurstIds(count) {
  const ids = new Set();
  while (ids.size < count) ids.add(randomNotificationId());
  return [...ids];
}

// Burst ringing (sw136/sw137): every one-shot timer/alarm
// schedule fires BURST_COUNT notifications BURST_INTERVAL_MS
// apart so it can't be missed with the screen locked or the
// app closed.
export const BURST_COUNT = 5;
export const BURST_INTERVAL_MS = 3000;

export function burstIdsForKey(key) {
  const ids = [numericIdForKey(key)];
  for (let i = 1; i < BURST_COUNT; i++) ids.push(numericIdForKey(`${key}-b${i}`));
  return ids;
}

function burstExtra(extra, key, index, scopeInfo) {
  return {
    ...(extra || {}),
    burstKey: String(key),
    burstIndex: index,
    burstCount: BURST_COUNT,
    ...(scopeInfo || {}),
  };
}

// Every id a cancel-by-key must clear: the one-shot burst, the
// weekly series triggers, and this-occurrence weekly followers.
// Legacy deterministic set - only schedules made before sw137
// (random stored ids) still carry these ids.
function derivedIdsForKey(key) {
  const ids = new Set(burstIdsForKey(key));
  for (let w = 1; w <= 7; w++) {
    ids.add(numericIdForKey(`${key}-w${w}`));
    for (let i = 1; i < BURST_COUNT; i++) ids.add(numericIdForKey(`${key}-w${w}-f${i}`));
  }
  return [...ids];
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

// Notification-received routing: a scheduled notification that
// fires while the app is OPEN arrives here ('localNotificationReceived'
// via the plugin's willPresent). The handler cancels the rest of
// the burst and starts the looping tone (see App.js).
let receivedHandler = null;
let receivedListenerRegistered = false;
export function onLocalNotificationReceived(handler) {
  receivedHandler = handler;
  const plugin = getLocalNotificationsPlugin();
  if (plugin && !receivedListenerRegistered && typeof plugin.addListener === 'function') {
    receivedListenerRegistered = true;
    try {
      const p = plugin.addListener('localNotificationReceived', (evt) => {
        try {
          receivedHandler && receivedHandler(evt);
        } catch (e) {}
      });
      if (p && typeof p.catch === 'function') {
        p.catch(() => {
          receivedListenerRegistered = false;
        });
      }
    } catch (e) {
      receivedListenerRegistered = false;
    }
  }
  return () => {
    if (receivedHandler === handler) receivedHandler = null;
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

// Diagnostic alert (sw138): Perm + system pending count, so
// on-device tests show exactly what the plugin accepted.
async function alertDiagnostic(plugin, perm) {
  try {
    const pending = typeof plugin.getPending === 'function' ? await plugin.getPending() : null;
    alert('Perm: ' + JSON.stringify(perm) + ' | Pending count: ' + (pending?.notifications?.length ?? 0));
  } catch (e) {}
}

// Diagnostic probe (sw138): one notification (spec-exact shape:
// id 12345, "Test Alarm" / "Ringing now!", +5s by default),
// then Perm/Pending alert. Missing plugin and schedule throws
// alert too. Used by the Settings test button.
export async function diagnoseLocalNotifications({ id = 12345, title = 'Test Alarm', body = 'Ringing now!', seconds = 5 } = {}) {
  const plugin = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.LocalNotifications : null;
  if (!plugin) {
    try { alert('LocalNotifications plugin missing'); } catch (e) {}
    return { ok: false, missing: true };
  }
  try {
    const perm = await plugin.requestPermissions();
    await plugin.schedule({
      notifications: [
        {
          id,
          title,
          body,
          schedule: { at: new Date(Date.now() + seconds * 1000) },
        },
      ],
    });
    await alertDiagnostic(plugin, perm);
    return { ok: true, perm };
  } catch (e) {
    try { alert('Schedule Error: ' + (e?.message || JSON.stringify(e))); } catch (err) {}
    return { ok: false, error: e };
  }
}

// Schedules a burst of BURST_COUNT notifications `seconds`
// from now, spaced BURST_INTERVAL_MS apart, so a timer/alarm
// rings repeatedly and can't be missed. Returns { key, ids }
// (all burst ids; callers store them for cancel),
// 'capacitor-failed' when the plugin is present but
// permission/scheduling failed (handled - no fallback), or
// null when no Capacitor plugin exists. burst:false schedules
// a single notification (Settings 5s test button).
// diagnose:true (timer start, sw138) surfaces the Perm/Pending
// diagnostic alerts instead of failing silently.
export async function scheduleLocalNotification({ key, title, body, seconds, extra, burst = true, diagnose = false }) {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin) {
    if (diagnose) {
      try { alert('LocalNotifications plugin missing'); } catch (e) {}
    }
    return null;
  }
  const useKey = key || `timer-${Date.now()}`;
  try {
    const perm = await plugin.requestPermissions();
    if (perm?.receive !== 'granted') {
      console.warn('[LocalNotifications] permission not granted:', perm?.receive);
      if (diagnose) await alertDiagnostic(plugin, perm);
      return 'capacitor-failed';
    }
    const baseTime = Date.now() + Math.max(1, Math.round(seconds)) * 1000;
    const expectedIds = freshBurstIds(burst === false ? 1 : BURST_COUNT);
    try {
      await plugin.schedule({
        notifications: expectedIds.map((id, i) => ({
          id,
          title: title || 'Timer',
          body: body || 'Time is up!',
          // Plugin source (v9): a not-found sound name falls back
          // to the system default chime, while omitting `sound`
          // delivers silently - so each burst ring keeps 'default'.
          sound: 'default',
          extra: burstExtra(extra, useKey, i, { burstScope: 'once', burstIds: expectedIds }),
          schedule: {
            at: new Date(baseTime + i * BURST_INTERVAL_MS),
            allowWhileIdle: true,
          },
        })),
      });
    } catch (err) {
      try {
        alert(
          diagnose
            ? 'Schedule Error: ' + (err?.message || JSON.stringify(err))
            : 'Notif Error: ' + (err?.message || err),
        );
      } catch (e) {}
      return 'capacitor-failed';
    }
    // Confirm the burst actually landed in the system pending
    // list - that list is what iOS presents from when the screen
    // is locked or the app is closed/backgrounded.
    const pending = await anyPending(plugin, expectedIds);
    if (pending === false) {
      console.warn('[LocalNotifications] burst ids not pending:', expectedIds);
      return 'capacitor-failed';
    }
    if (diagnose) await alertDiagnostic(plugin, perm);
    return { key: useKey, ids: expectedIds };
  } catch (err) {
    console.warn('[LocalNotifications] schedule failed:', err?.message || err);
    return 'capacitor-failed';
  }
}

// Cancels by key (string), stored ref ({ key, ids }), or bare
// id list ({ ids } / number[]). Unions the deterministic
// derived set for the key so the whole burst/series clears
// even if stored ids were lost.
export async function cancelLocalNotification(ref) {
  const plugin = getLocalNotificationsPlugin();
  if (!plugin || !ref || ref === 'capacitor-failed') return;
  try {
    const ids = new Set();
    const add = (id) => {
      const n = Number(id);
      if (Number.isFinite(n) && n > 0) ids.add(n);
    };
    let key = null;
    if (typeof ref === 'string') {
      key = ref;
    } else if (Array.isArray(ref)) {
      ref.forEach(add);
    } else if (typeof ref === 'object') {
      if (Array.isArray(ref.ids)) ref.ids.forEach(add);
      if (ref.key) key = String(ref.key);
    }
    if (key && key !== 'capacitor-failed') derivedIdsForKey(key).forEach(add);
    if (ids.size === 0) return;
    await plugin.cancel({ notifications: [...ids].map((id) => ({ id })) });
  } catch (e) {
    // Already fired or gone; nothing to cancel.
  }
}

// After a burst notification fires while the app is open, cancel
// whatever of its burst is still pending (the looping tone in
// App.js replaces the remaining rings). Weekly series triggers
// are preserved - only this occurrence's one-shot followers go.
export async function cancelRemainingBurst(extra) {
  if (!extra) return;
  // Payload-carried ids first: fresh schedules use random ids,
  // so derivation alone cannot find them - each notification's
  // own `extra` carries the ids of its remaining siblings.
  if (extra.burstScope === 'weekly') {
    if (Array.isArray(extra.followerIds) && extra.followerIds.length) {
      await cancelLocalNotification({ ids: extra.followerIds });
      return;
    }
    // Legacy deterministic schedules (pre-sw137).
    const w = Number(extra.weekday);
    const key = extra.burstKey ? String(extra.burstKey) : null;
    if (key && w >= 1 && w <= 7) {
      await cancelLocalNotification({
        ids: [1, 2, 3, 4].map((i) => numericIdForKey(`${key}-w${w}-f${i}`)),
      });
    }
    return;
  }
  if (Array.isArray(extra.burstIds) && extra.burstIds.length) {
    await cancelLocalNotification({ ids: extra.burstIds });
    return;
  }
  if (extra.burstKey) await cancelLocalNotification(String(extra.burstKey));
}

// Seconds from now until the next occurrence of clock time
// hour:minute on a plugin weekday (1 = Sunday .. 7 = Saturday).
function secondsUntilWeekday(weekday, hour, minute) {
  const targetDay = weekday - 1;
  const now = new Date();
  for (let add = 0; add < 8; add++) {
    const candidate = new Date(now);
    candidate.setDate(candidate.getDate() + add);
    if (candidate.getDay() !== targetDay) continue;
    candidate.setHours(hour, minute, 0, 0);
    const diff = candidate.getTime() - now.getTime();
    if (diff > 0) return Math.max(1, Math.round(diff / 1000));
  }
  return 86400;
}

// Schedules weekly-repeating alarms: one native repeating
// calendar trigger per weekday spec ({ weekday: 1-7, hour,
// minute }) plus, for the NEXT occurrence only, one-shot burst
// followers at +3/+6/+9/+12s so that occurrence rings 5 times;
// the series itself then rings weekly until cancelled (the
// restore-on-open path re-arms followers for upcoming
// occurrences). Returns { key, ids } (all ids stored by
// callers), or 'capacitor-failed' / null as in
// scheduleLocalNotification. If no weekly id lands in the
// system pending list, falls back to a one-shot burst at
// fallbackSeconds (next occurrence).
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
    const notifications = [];
    const expectedIds = [];
    const usedIds = new Set();
    const nextRandomId = () => {
      let id = randomNotificationId();
      while (usedIds.has(id)) id = randomNotificationId();
      usedIds.add(id);
      return id;
    };
    for (const spec of specs) {
      const seriesId = nextRandomId();
      const followerIds = Array.from({ length: BURST_COUNT - 1 }, () => nextRandomId());
      expectedIds.push(seriesId, ...followerIds);
      notifications.push({
        id: seriesId,
        title: title || 'Alarm',
        body: body || 'Alarm ringing now',
        sound: 'default',
        extra: burstExtra(extra, useKey, 0, { burstScope: 'weekly', weekday: spec.weekday, followerIds }),
        schedule: {
          on: { weekday: spec.weekday, hour: spec.hour, minute: spec.minute },
          repeats: true,
          allowWhileIdle: true,
        },
      });
      const occAt = Date.now() + secondsUntilWeekday(spec.weekday, spec.hour, spec.minute) * 1000;
      for (let i = 1; i < BURST_COUNT; i++) {
        const followerId = followerIds[i - 1];
        notifications.push({
          id: followerId,
          title: title || 'Alarm',
          body: body || 'Alarm ringing now',
          sound: 'default',
          extra: burstExtra(extra, useKey, i, { burstScope: 'weekly', weekday: spec.weekday, followerIds }),
          schedule: {
            at: new Date(occAt + i * BURST_INTERVAL_MS),
            allowWhileIdle: true,
          },
        });
      }
    }
    try {
      await plugin.schedule({ notifications });
    } catch (err) {
      try { alert('Notif Error: ' + (err?.message || err)); } catch (e) {}
      return 'capacitor-failed';
    }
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
    return { key: useKey, ids: expectedIds };
  } catch (err) {
    console.warn('[LocalNotifications] repeating schedule failed:', err?.message || err);
    return 'capacitor-failed';
  }
}

// Timer/alarm bridge used by TimerPage. Resolves to { key, ids }
// (the burst set, stored by callers), or 'capacitor-failed'
// (plugin present but failed), or null (no Capacitor plugin -
// caller falls back).
export async function startTimerBridge({ seconds, label, key, body, extra, diagnose }) {
  return scheduleLocalNotification({
    key: key || `timer-${Date.now()}`,
    title: label || 'Timer',
    body: body || 'Time is up!',
    seconds,
    extra,
    diagnose,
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
