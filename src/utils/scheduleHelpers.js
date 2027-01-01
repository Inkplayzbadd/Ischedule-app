// sw245: schedule/todo share-text builders and schedule-alarm
// storage helpers, moved verbatim from App.js (no behavior
// change). ALARMS_STORAGE_KEY / SCHEDULE_ALARM_ADDED_EVENT stay
// defined by TimerPage - the @ischedule/timerAlarms/v1 key is
// frozen (see src/data/storageKeys.js).
import { DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { cancelTimerBridge } from './alarmKit';
import {
  ALARMS_STORAGE_KEY,
  SCHEDULE_ALARM_ADDED_EVENT,
} from '../components/TimerPage';
import {
  addDays,
  eventsOn,
  formatDayHeading,
  formatMinutes,
  formatWeekRange,
  fromISODate,
  timeToMinutes,
  toISODate,
} from './date';

export function buildScheduleShareText(weekStart, events) {
  const lines = [`Schedule — ${formatWeekRange(weekStart)}`, ''];

  for (let i = 0; i < 7; i += 1) {
    const iso = toISODate(addDays(weekStart, i));
    const dayEvents = eventsOn(events, iso);
    if (dayEvents.length === 0) continue;

    lines.push(formatDayHeading(iso));
    for (const event of dayEvents) {
      lines.push(
        `- ${event.title} (${formatMinutes(timeToMinutes(event.start))} – ${formatMinutes(
          timeToMinutes(event.end),
        )})`,
      );
    }
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function buildAssignmentsOverviewShareText(groups) {
  return buildRestoreFormatText(
    (groups || []).map((group) => ({
      category: group.category,
      titles: (group.items || []).map((todo) => todo.title),
    })),
  );
}

// Simple round-trippable list format used by every share entry
// point (and understood by Restore Data's text box):
//   Category - School
//   List - Homework
//   - Essay
export function buildRestoreFormatText(sections) {
  const blocks = [];
  for (const section of sections || []) {
    const titles = (section.titles || [])
      .map((title) => String(title || '').trim())
      .filter(Boolean);
    if (titles.length === 0) continue;
    const lines = [`Category - ${String(section.category || '').trim() || 'Restored'}`];
    titles.forEach((title, index) => {
      lines.push(index === 0 ? `List - ${title}` : `- ${title}`);
    });
    blocks.push(lines.join('\n'));
  }
  return blocks.join('\n\n');
}

export function buildTodoShareText(todos) {
  const order = [];
  const titlesByCategory = new Map();
  for (const todo of todos || []) {
    const category = String(todo.category || '').trim() || 'Restored';
    if (!titlesByCategory.has(category)) {
      titlesByCategory.set(category, []);
      order.push(category);
    }
    titlesByCategory.get(category).push(todo.title);
  }
  return buildRestoreFormatText(
    order.map((category) => ({ category, titles: titlesByCategory.get(category) })),
  );
}

// sw181: when an event saves with its Schedule alarm on, also
// create an enabled Timer alarm for the wheel time and schedule
// a local notification for the event's exact date at that time.
// The alarm is appended to TimerPage's storage and emitted so
// TimerPage merges it into its live Alarms list at once. The
// event itself saves as usual (the alarm fields are not part of
// the stored event). Best-effort: never fails the event save.
export async function addScheduleAlarmForEvent(payload) {
  try {
    const title = String(payload?.title || '').trim();
    const notes = String(payload?.notes || '').trim();
    const dateISO = String(payload?.date || '');
    const minValue = Number(payload?.scheduleAlarmMin);
    if (!dateISO || !Number.isFinite(minValue)) return null;
    const clampedMin = Math.max(0, Math.min(24 * 60 - 1, Math.round(minValue)));
    const hour24 = Math.floor(clampedMin / 60);
    const minute = clampedMin % 60;
    const hour = ((hour24 + 11) % 12) + 1;
    const period = hour24 < 12 ? 'AM' : 'PM';
    // sw194: the alarm always carries the event's Title (never
    // description-first); the description rides along in the
    // notification body instead.
    const label = title || 'Event Alarm';
    const fireDate = fromISODate(dateISO);
    fireDate.setHours(hour24, minute, 0, 0);
    const dateNoYear = fireDate.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
    const body = notes ? `${label} — ${notes}` : `${dateNoYear} ${label}`;

    let existing = null;
    try {
      const raw = await AsyncStorage.getItem(ALARMS_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (Array.isArray(parsed)) existing = parsed;
    } catch (e) {
      // Fall through to the fresh-install seed below.
    }
    if (!existing) {
      existing = [
        {
          id: 1,
          hour: 6,
          minute: 0,
          period: 'AM',
          label: 'Alarm',
          on: false,
          notifId: null,
          notifIds: [],
          alarmKitId: null,
          repeatDays: [false, false, false, false, false, false, false],
          soundIdx: 0,
          snoozeOn: true,
          snoozeMinutes: 5,
        },
      ];
    }
    let alarmId = Date.now();
    while (existing.some((a) => String(a?.id) === String(alarmId))) {
      alarmId += 1;
    }

    let notifIds = [];
    let notifId = null;
    try {
      const plugin =
        typeof window !== 'undefined'
          ? window.Capacitor?.Plugins?.LocalNotifications
          : null;
      if (plugin && typeof plugin.schedule === 'function') {
        try {
          if (typeof plugin.requestPermissions === 'function') {
            await plugin.requestPermissions();
          }
        } catch (e) {
          // Schedule attempt below still applies.
        }
        const notificationId = Math.floor(Math.random() * 2000000000) + 1;
        await window.Capacitor?.Plugins?.LocalNotifications?.schedule({
          notifications: [
            {
              id: notificationId,
              title: label,
              body,
              extra: {
                kind: 'alarm',
                alarmId,
                hour,
                minute,
                period,
                label,
                snoozeMinutes: 5,
                snoozeOn: true,
                eventDate: dateISO,
                eventTitle: title,
                ...(notes ? { notes } : {}),
              },
              // sw225: isoNoMillis string (like alarmKit) so iOS
              // waits for the exact fire time instead of firing now.
              schedule: { at: fireDate.toISOString().replace(/\.\d{3}Z$/, 'Z') },
            },
          ],
        });
        notifIds = [notificationId];
        notifId = notificationId;
      }
    } catch (e) {
      notifIds = [];
      notifId = null;
    }

    const alarm = {
      id: alarmId,
      hour,
      minute,
      period,
      label,
      on: true,
      notifId,
      notifIds,
      alarmKitId: notifId ? `alarm-${alarmId}` : null,
      repeatDays: [false, false, false, false, false, false, false],
      soundIdx: 0,
      snoozeOn: true,
      snoozeMinutes: 5,
      eventDate: dateISO,
      eventTitle: title,
      ...(notes ? { notes } : {}),
    };
    await AsyncStorage.setItem(
      ALARMS_STORAGE_KEY,
      JSON.stringify([...existing, alarm]),
    );
    DeviceEventEmitter.emit(SCHEDULE_ALARM_ADDED_EVENT, alarm);
    return alarm;
  } catch (e) {
    return null;
  }
}

// sw242: when an event is deleted, remove any schedule alarm
// bound to it (same eventDate + eventTitle) and cancel its
// pending notifications, so deleted events never leave orphaned
// alarms ringing. Best-effort: never blocks the delete flow, and
// only ever rewrites ALARMS_STORAGE_KEY with the survivors.
export async function removeScheduleAlarmsForEvent(event) {
  try {
    if (!event?.date || !event?.title) return;
    const raw = await AsyncStorage.getItem(ALARMS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!Array.isArray(parsed)) return;
    const isOrphan = (a) =>
      a && a.eventDate === event.date && a.eventTitle === event.title;
    const orphaned = parsed.filter(isOrphan);
    if (orphaned.length === 0) return;
    for (const alarm of orphaned) {
      const ids = [
        alarm.notifId,
        ...(Array.isArray(alarm.notifIds) ? alarm.notifIds : []),
      ].filter(Boolean);
      try {
        await cancelTimerBridge({ key: `alarm-${alarm.id}`, ids });
      } catch (e) {
        // Bridge cancel is best-effort; expo ids below still run.
      }
      for (const id of [...new Set(ids)]) {
        try {
          await Notifications.cancelScheduledNotificationAsync(id);
        } catch (e) {
          // Already fired or gone; nothing to cancel.
        }
      }
    }
    await AsyncStorage.setItem(
      ALARMS_STORAGE_KEY,
      JSON.stringify(parsed.filter((a) => !isOrphan(a))),
    );
  } catch (e) {
    // Cleanup is best-effort; the event delete already succeeded.
  }
}
