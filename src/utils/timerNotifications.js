// sw245: alarm/timer notification scheduling and repeat/label
// formatting helpers, moved verbatim from TimerPage.js (no
// behavior change). TimerPage imports back the helpers its UI
// still uses (ALARM_SOUNDS, SNOOZE_OPTIONS, WEEKDAY_FULL,
// snapSnoozeMinutes, the repeat/label formatters, scheduleAlarm,
// cancelAlarm, scheduleTimerEnd, cancelTimerAlerts).
import * as Notifications from 'expo-notifications';
import {
  cancelTimerBridge,
  getLocalNotificationsPlugin,
  scheduleRepeatingLocalNotifications,
  startTimerBridge,
} from './alarmKit';

export const ALARM_SOUNDS = ['None', 'Radar', 'Alerts', 'Timeless', 'iPhone Round N Round'];

export const SNOOZE_OPTIONS = [5, 10, 15, 20];

export const WEEKDAY_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Snap any saved snooze duration (older versions offered 14 etc.)
// to the nearest current option.
export function snapSnoozeMinutes(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SNOOZE_OPTIONS[0];
  return SNOOZE_OPTIONS.reduce(
    (best, option) => (Math.abs(option - value) < Math.abs(best - value) ? option : best),
    SNOOZE_OPTIONS[0],
  );
}

export function derivedRepeatFromLabel(label) {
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

export function baseLabelFromLabel(label) {
  const text = String(label || '').trim();
  if (/^Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)$/i.test(text)) return '';
  return text
    .replace(/\s*•\s*(Every day|Weekdays|Weekends|Every (Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday))\s*$/i, '')
    .trim();
}

export function repeatSummary(days) {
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

export function buildAlarmLabel(baseLabel, days) {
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

export function alarmTriggerSpecs(alarm) {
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
export function secondsUntilAlarm(alarm) {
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

export async function scheduleAlarm(alarm, { eventsList } = {}) {
  // sw194: schedule alarms (eventDate set) ring under the event's
  // title even if a legacy stored label holds the description;
  // ordinary alarms keep their own label.
  const displayLabel = alarm.eventTitle || alarm.label || 'Alarm';
  // sw225/sw260: body is the fire-date + that day's events (was the
  // raw clock time), matching the timer-end bodies. Computed here,
  // before the plugin branch, so the expo-notifications fallback
  // below can use it too (it was block-scoped to the Capacitor
  // branch, silently failing every Expo-path alarm schedule).
  const body = formatEndNotificationBody(Date.now() + secondsUntilAlarm(alarm) * 1000, eventsList, displayLabel);
  try {
    // Capacitor shell: standard local notifications own alarms.
    // Convert the target time to total seconds from now and
    // schedule; no expo-notifications fallback when present.
    if (getLocalNotificationsPlugin()) {
      const days =
        Array.isArray(alarm.repeatDays) && alarm.repeatDays.length === 7
          ? alarm.repeatDays
          : derivedRepeatFromLabel(alarm.label);
      // Tap payload: tapping this notification in the app when
      // it fires opens straight to the alarm (see App.js tap
      // routing), mirroring the expo path's data.
      const alarmExtra = {
        kind: 'alarm',
        alarmId: alarm.id,
        hour: alarm.hour,
        minute: alarm.minute,
        period: alarm.period,
        label: displayLabel,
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
          title: displayLabel,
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
        label: displayLabel,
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
          title: displayLabel,
          body,
          sound: true,
          categoryId: 'alarm',
          data: {
            kind: 'alarm',
            alarmId: alarm.id,
            hour: alarm.hour,
            minute: alarm.minute,
            period: alarm.period,
            label: displayLabel,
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

export async function cancelAlarm(alarm) {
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
export function formatEndNotificationBody(fireDateMs, eventsList, labelText) {
  const d = new Date(fireDateMs);
  const dateNoYear = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const isoDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const matchingEvents = (eventsList || []).filter((e) => e && e.date === isoDate);
  // sw194: the day's event titles always lead the body, so the
  // title is clear on the Lock Screen even for timer/alarm ends.
  const matchingTitles = matchingEvents
    .map((e) => String(e.title || '').trim())
    .filter(Boolean);
  if (matchingTitles.length > 0) {
    return `${dateNoYear} ${matchingTitles.join(', ')}`;
  }
  return labelText ? `${dateNoYear} ${labelText}` : `${dateNoYear} No events planned`;
}

export function formatTimerDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${m}:${ss}`;
}

export function timerSublabel(totalSeconds, label) {
  if (label && label !== 'Timer') return label;
  const h = Math.floor(totalSeconds / 3600);
  const m = Math.floor((totalSeconds % 3600) / 60);
  const s = totalSeconds % 60;
  if (h > 0) return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
  if (m > 0) return s > 0 ? `${m} min ${s} sec` : `${m} min`;
  return `${s} sec`;
}

export async function scheduleTimerEnd(endsAt, label, totalSeconds, soundName, eventsList) {
  // Capacitor LocalNotifications first when present (exclusive);
  // expo local notification only when no Capacitor plugin exists.
  // soundName rides in the payload so a notification arriving
  // while the app is open loops the selected preset (sw146).
  const remainingSeconds = Math.max(1, Math.round((endsAt - Date.now()) / 1000));
  // sw225: lock-screen body shows the fire date + that day's
  // events (the bridge burst below fires at endsAt via
  // isoNoMillis-dated schedules — never immediately).
  const timerBody = formatEndNotificationBody(endsAt, eventsList, label || 'Timer');
  const alarmKitId = await startTimerBridge({
    seconds: remainingSeconds,
    label: label || 'Timer',
    body: timerBody,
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
        body: timerBody,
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

export async function cancelTimerNotif(notifId) {
  if (!notifId) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notifId);
  } catch (e) {
    // Already fired or gone; nothing to cancel.
  }
}

// Cancels whichever alert(s) a running/paused timer actually
// scheduled: Capacitor or expo local notification.
export async function cancelTimerAlerts(timer) {
  if (!timer) return;
  if (timer.notifId) await cancelTimerNotif(timer.notifId);
  if (timer.alarmKitId) await cancelTimerBridge(timer.alarmKitId);
}
