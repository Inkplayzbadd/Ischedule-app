import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  DeviceEventEmitter,
  Easing,
  Linking,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import * as Notifications from 'expo-notifications';
import { cancelRemainingBurst, cancelTimerBridge, onLocalNotificationReceived, onLocalNotificationTap, scheduleSnoozeNotification, startAlarmChime } from './src/utils/alarmKit';
import { placeCursorAtEnd } from './src/utils/textInputCursor';

import { BlurView } from 'expo-blur';
import AccentGlossFill from './src/components/AccentGlossFill';
import CrossPageDragGhost from './src/components/CrossPageDragGhost';
import KeyboardDoneAccessory, {
  KEYBOARD_DONE_ACCESSORY_ID,
} from './src/components/KeyboardDoneAccessory';
import { DEFAULT_TODO_COLOR, TEXT_SCALES, ThemeContext, palette as paletteDark, paletteLight, radius, shadow, spacing, useTheme } from './src/theme';
import {
  addDays,
  addMonths,
  eventsOn,
  formatDayHeading,
  formatMinutes,
  formatWeekRange,
  fromISODate,
  startOfWeek,
  timeToMinutes,
  toISODate,
  todayISO,
} from './src/utils/date';
import {
  FAB_PRESS_IN_SPRING,
  SHEET_SLIDE_SPRING,
  animatePressRelease,
} from './src/utils/motion';
import { useEvents } from './src/hooks/useEvents';
import { useTodos } from './src/hooks/useTodos';
import { describeError } from './src/data/eventsRepository';
import {
  getTodoDragSession,
  setTodoDragCrossPage,
  setTodoDragHoverFab,
  subscribeTodoDragPointer,
  subscribeTodoDragSession,
} from './src/utils/todoDragSession';
import { categoryKey, describeTodoError } from './src/data/todosRepository';
import { DEFAULT_APP_SETTINGS, readAppSettings, readEmptyCategories, readTodoOrder, writeAppSettings, writeEmptyCategories, writeTodoOrder } from './src/data/localStore';
import { isPageDragLocked, setBackgroundScrollLocked, setPageDragLocked } from './src/utils/pageDragLock';
import { guardInstantPress, guardPress, setSwipeActive, useSwipeGuard } from './src/utils/swipeGuard';
import useInstantPress from './src/utils/useInstantPress';
import {
  blurAccessoryTarget,
  dismissKeyboard,
  focusAccessoryTarget,
  syncAccessoryFromField,
} from './src/utils/keyboardAccessoryStore';
import WeekCalendar from './src/components/WeekCalendar';
import MonthLabel from './src/components/MonthLabel';
import EventCard from './src/components/EventCard';
import EventEditor from './src/components/EventEditor';
import EventDetailSheet from './src/components/EventDetailSheet';
import TodoBoard, { groupTodos } from './src/components/TodoBoard';
import AssignmentsOverview from './src/components/AssignmentsOverview';
import TodoEditor from './src/components/TodoEditor';
import TodoQuickAdd from './src/components/TodoQuickAdd';
import TodoCategoryCreator from './src/components/TodoCategoryCreator';
import SettingsSheet from './src/components/SettingsSheet';
import ConfirmDialog from './src/components/ConfirmDialog';
import RestoreDataSheet from './src/components/RestoreDataSheet';
import StorageWars from './src/components/StorageWars';
import MinigamesSheet from './src/components/MinigamesSheet';
import * as Haptics from 'expo-haptics';
import ViewToggle from './src/components/ViewToggle';
import TimerPage, { ALARMS_STORAGE_KEY, SCHEDULE_ALARM_ADDED_EVENT, ALARM_EDITOR_CLOSED_EVENT } from './src/components/TimerPage';
import IconButton from './src/components/IconButton';
import LiveUpdateBanner from './src/components/LiveUpdateBanner';
import { BUILD_LABEL, BUILD_STORAGE_KEY, BUILD_TAG } from './src/buildInfo';
import { APP_VERSION } from './src/version';
import StartupErrorBoundary from './src/components/StartupErrorBoundary';
import AlarmChimeOverlay from './src/components/AlarmChimeOverlay';

export default function App() {
  return (
    <StartupErrorBoundary>
      <SafeAreaProvider>
        <AppShell />
      </SafeAreaProvider>
    </StartupErrorBoundary>
  );
}

function buildScheduleShareText(weekStart, events) {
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

function buildAssignmentsOverviewShareText(groups) {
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
function buildRestoreFormatText(sections) {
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

function buildTodoShareText(todos) {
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
async function addScheduleAlarmForEvent(payload) {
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
async function removeScheduleAlarmsForEvent(event) {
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

function AppShell() {
  // sw203: global swipe tap-guard tracker (see utils/swipeGuard).
  useSwipeGuard();
  const insets = useSafeAreaInsets();
  const [firedAlarm, setFiredAlarm] = useState(null);

  // Restart (snooze) a fired alarm: schedule a one-off
  // notification snoozeMinutes from now with the default sound,
  // then clear the banner. When that fires, the listener below
  // pops the banner again.
  const scheduleSnooze = useCallback(async (fired) => {
    if (!fired) return;
    setFiredAlarm(null);
    const minutes = Math.max(1, fired.snoozeMinutes || 5);
    const when = new Date(Date.now() + minutes * 60000);
    const alarmKitId = await scheduleSnoozeNotification({
      id: null,
      fixedTimestampMs: when.getTime(),
      hour24: when.getHours(),
      minute: when.getMinutes(),
      weekdays: [],
      title: fired.label || 'Alarm',
      extra: {
        kind: 'alarm',
        alarmId: fired.alarmId ?? null,
        hour: fired.hour ?? null,
        minute: fired.minute ?? null,
        period: fired.period || null,
        label: fired.label || 'Alarm',
        snoozeMinutes: fired.snoozeMinutes ?? 5,
        snoozeOn: fired.snoozeOn !== false,
      },
    });
    if (alarmKitId) return;
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: fired.label || 'Alarm',
          body:
            fired.hour != null
              ? `${fired.hour}:${String(fired.minute ?? 0).padStart(2, '0')} ${fired.period || ''} alarm`
              : 'Alarm',
          sound: true,
          categoryId: 'alarm',
          data: {
            kind: 'alarm',
            alarmId: fired.alarmId,
            hour: fired.hour,
            minute: fired.minute,
            period: fired.period,
            label: fired.label,
            snoozeMinutes: fired.snoozeMinutes,
            snoozeOn: fired.snoozeOn,
          },
        },
        trigger: { type: 'date', date: when, channelId: 'alarms' },
      });
    } catch (e) {
      // Best effort: banner already cleared.
    }
  }, []);

  // Alarm firing: scheduled local notifications go off via the
  // system even when the app is closed (default iPhone sound).
  // Received-while-open and tapped-from-system both pop the
  // custom top banner; the 'alarm' category adds Restart/Dismiss
  // action buttons on the system notification itself.
  useEffect(() => {
    let receivedSub;
    let responseSub;
    try {
      try {
        const categoryPromise = Notifications.setNotificationCategoryAsync('alarm', [
          { identifier: 'RESTART_ALARM', title: 'Restart', options: [] },
          { identifier: 'DISMISS_ALARM', title: 'Dismiss', options: [] },
        ]);
        if (categoryPromise?.catch) categoryPromise.catch(() => {});
        const timerCategoryPromise = Notifications.setNotificationCategoryAsync('timer', [
          { identifier: 'DISMISS_TIMER', title: 'Dismiss', options: [] },
        ]);
        if (timerCategoryPromise?.catch) timerCategoryPromise.catch(() => {});
        // Drop stale placeholder notifications scheduled by older
        // builds (blank 'Schedule' / 'Notification' banners).
        (async () => {
          try {
            const scheduled = await Notifications.getAllScheduledNotificationsAsync();
            for (const entry of scheduled || []) {
              const content = entry?.content || {};
              const title = content.title || '';
              const body = content.body || '';
              const hasKind = !!content.data?.kind;
              const blankTitle = title === '' || title === 'Schedule';
              const blankBody = body === '' || body === 'Notification';
              if (!hasKind && blankTitle && blankBody) {
                await Notifications.cancelScheduledNotificationAsync(entry.identifier);
              }
            }
          } catch (e) {}
        })();
      } catch (e) {
        // Category actions are iOS-only; ignore elsewhere.
      }
      const toFiredAlarm = (notification) => {
        const content = notification?.request?.content || notification?.content || {};
        const data = content.data || {};
        if (data.kind !== 'alarm' && data.alarmId == null) return null;
        return {
          alarmId: data.alarmId ?? null,
          hour: typeof data.hour === 'number' ? data.hour : null,
          minute: typeof data.minute === 'number' ? data.minute : null,
          period: data.period || null,
          label: data.label || content.title || 'Alarm',
          snoozeMinutes: typeof data.snoozeMinutes === 'number' ? data.snoozeMinutes : 5,
          snoozeOn: data.snoozeOn !== false,
        };
      };
      receivedSub = Notifications.addNotificationReceivedListener((notification) => {
        const fired = toFiredAlarm(notification);
        if (fired) setFiredAlarm(fired);
      });
      responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
        if (response?.actionIdentifier === 'DISMISS_TIMER') {
          try {
            const reqId = response.notification?.request?.identifier;
            if (reqId) Notifications.dismissNotificationAsync(reqId)?.catch?.(() => {});
          } catch (e) {}
          return;
        }
        const fired = toFiredAlarm(response?.notification);
        if (!fired) {
          // Timer notification tap: just bring the user to Timer.
          switchViewRef.current?.('timer');
          return;
        }
        if (response?.actionIdentifier === 'RESTART_ALARM') {
          scheduleSnooze(fired);
        } else if (response?.actionIdentifier === 'DISMISS_ALARM') {
          setFiredAlarm(null);
        } else {
          // Plain tap: open right at the alarm (Timer page +
          // fired-alarm banner), same as the Capacitor tap path.
          setFiredAlarm(fired);
          switchViewRef.current?.('timer');
        }
      });
    } catch (e) {
      // Notifications unavailable (e.g. web); iOS system delivery
      // of closed-app scheduled alarms is unaffected.
    }
    return () => {
      try { receivedSub?.remove(); } catch (e) {}
      try { responseSub?.remove(); } catch (e) {}
    };
  }, [scheduleSnooze]);
  const { width, height: windowHeight } = useWindowDimensions();
  const pageInnerWidth = Math.max(0, Math.min(width, 640) - spacing.lg * 2);
  const pageWidthRef = useRef(pageInnerWidth);
  pageWidthRef.current = pageInnerWidth;
  const searchMaxWidth = Math.max(120, pageInnerWidth - 156);
  // sw175: cap the results panel to the space actually left on
  // screen below the header, so it can never run off the bottom.
  const searchDropdownMaxHeight = Math.max(
    96,
    windowHeight - (insets.top + spacing.md + 54) - spacing.sm,
  );

  const [activeView, setActiveView] = useState('schedule');
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const [selectedISO, setSelectedISO] = useState(() => todayISO());
  // sw168: the calendar's blue selection bubble appears ONLY
  // after the user taps a date. Default load and any month/week
  // scrolling leave nothing selected.
  const [selectionBubbleOn, setSelectionBubbleOn] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [eventEditorOpen, setEventEditorOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState(null);
  // sw193: event whose quick time/colour sheet is open (card pencil).
  const [quickEditEvent, setQuickEditEvent] = useState(null);
  const [todoEditorOpen, setTodoEditorOpen] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [newCategoryOpen, setNewCategoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);
  const pendingSharedImageUriRef = useRef(null);
  const clearPendingSharedImage = useCallback(async () => {
    const uri = pendingSharedImageUriRef.current;
    pendingSharedImageUriRef.current = null;
    if (!uri) return;
    try {
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch (e) {
      // Best-effort cleanup of the shared temp photo.
    }
  }, []);
  const [storageWarsOpen, setStorageWarsOpen] = useState(false);
  const [minigamesOpen, setMinigamesOpen] = useState(false);
  const [minigamesOrigin, setMinigamesOrigin] = useState(null);
  const [startView, setStartView] = useState('schedule');
  // Main Settings behaviour (checked-below ordering, add-to-top,
  // board columns, text size, delete confirmations, Dark Mode).
  // Loaded with startView at startup; the ref mirrors it for
  // callbacks that must read the latest value when they fire.
  const [appSettings, setAppSettings] = useState(DEFAULT_APP_SETTINGS);
  // Active palette for AppShell and (via ThemeContext below) the
  // whole tree: Main Settings Dark Mode off flips every surface.
  const palette = appSettings.darkMode === false ? paletteLight : paletteDark;
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const appSettingsRef = useRef(DEFAULT_APP_SETTINGS);
  // Pending delete confirmation (null = no dialog showing).
  const [confirmState, setConfirmState] = useState(null);
  // Delete gate for the "Show confirmation message when deleting"
  // setting: resolves true at once when the setting is off,
  // otherwise waits for the ConfirmDialog answer.
  const confirmDelete = useCallback((request) => {
    if (appSettingsRef.current.confirmDelete === false) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      setConfirmState({ ...request, resolve });
    });
  }, []);
  const settleConfirm = useCallback((answer) => {
    setConfirmState((prev) => {
      if (prev) prev.resolve(answer);
      return null;
    });
  }, []);
  // Page order follows the starting-screen choice: Schedule-first
  // (default) puts Schedule on the left and Tasks on the right;
  // choosing Tasks in Main Settings swaps them. The ref mirrors it
  // for the gesture handlers created once with useMemo/useCallback.
  const scheduleFirst = startView !== 'todos';
  const scheduleFirstRef = useRef(true);
  scheduleFirstRef.current = scheduleFirst;
  const [startupViewLoaded, setStartupViewLoaded] = useState(false);
  const [settingsOrigin, setSettingsOrigin] = useState(null);
  const [savedCategories, setSavedCategories] = useState([]);
  const [savedCategoriesLoaded, setSavedCategoriesLoaded] = useState(false);
  const [todoOrder, setTodoOrder] = useState({});
  const [todoOrderLoaded, setTodoOrderLoaded] = useState(false);
  const [todoPreset, setTodoPreset] = useState({ category: '', colorKey: undefined });
  const [toast, setToast] = useState('');
  const [showLiveUpdate, setShowLiveUpdate] = useState(false);
  // Nonce for the "Assignment added" pill (same slide-up animation
  // as the live-update pill, green tick instead of lime).
  const [assignmentAddedNonce, setAssignmentAddedNonce] = useState(0);
  // Search-tap target flashed white for ~1.5s on its page instead of
  // opening its editor: { kind: 'event'|'todo'|'category', id?, key? }.
  const [searchHighlight, setSearchHighlight] = useState(null);
  const searchHighlightTimer = useRef(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchMounted, setSearchMounted] = useState(false);
  // sw222: the top-left menu is now an animated hamburger-to-arrow
  // button plus a floating vertical icon rail below it (no more
  // AnchoredPopover text menu). menuMorphAnim (0 = hamburger,
  // 1 = arrow) drives both the three bar transforms and the rail's
  // scale/fade entrance; menuRailMounted keeps the rail in the tree
  // through its exit animation. The rail stays mounted only while
  // open/opening, so icons are never tappable when invisible.
  const [menuRailMounted, setMenuRailMounted] = useState(false);
  const menuMorphAnim = useRef(new Animated.Value(0)).current;
  const [menuRailItemAnims] = useState(() =>
    Array.from({ length: 3 }, () => new Animated.Value(0)),
  );
  const searchAnim = useRef(new Animated.Value(0)).current;
  const searchDropAnim = useRef(new Animated.Value(0)).current;
  // Edit-mode row entrance: drops down from behind the top pill.
  const editModeDropAnim = useRef(new Animated.Value(0)).current;
  // sw220: delete-mode row gets the same drop-in entrance.
  const deleteModeDropAnim = useRef(new Animated.Value(0)).current;
  // sw173: Done button pop (scale) in edit mode; busy guard so a
  // second tap mid-pop can't restart/conflict the exit.
  const editDonePopAnim = useRef(new Animated.Value(1)).current;
  const editDonePopBusyRef = useRef(false);
  const selectedISORef = useRef(selectedISO);
  selectedISORef.current = selectedISO;
  // Blue + FAB: measured on demand while an assignment carries over
  // to Schedule, so dropping onto it can add the event (see the
  // cross-page drag subscriber below). fabHotAnim springs the FAB
  // up while the dragged row hovers it.
  const fabRef = useRef(null);
  const fabRectRef = useRef(null);
  const fabHoverRef = useRef(false);
  const fabHotAnim = useRef(new Animated.Value(1)).current;
  const [fabDragHover, setFabDragHover] = useState(false);
  useEffect(() => {
    Animated.spring(fabHotAnim, {
      toValue: fabDragHover ? 1.18 : 1,
      ...FAB_PRESS_IN_SPRING,
      useNativeDriver: true,
    }).start();
  }, [fabDragHover, fabHotAnim]);
  // True while an assignment row drag is live. The inactive page
  // stays mounted (invisible) during a drag so the dragged row's
  // PanResponder and drop handlers survive a mid-drag page flip;
  // at rest the inactive page also drops pointerEvents (below).
  const [dragActive, setDragActive] = useState(false);
  useEffect(
    () =>
      subscribeTodoDragSession(() => {
        setDragActive(getTodoDragSession().active);
      }),
    [],
  );
  // Page swish state: true while the Schedule<->Tasks slide runs.
  // The screen locks for the duration (switches and swipes are
  // ignored) and both pages stay visible so the slide reads as one
  // continuous move; at rest the inactive page hides again.
  const [swishing, setSwishing] = useState(false);
  const swishingRef = useRef(false);
  const swishingTimeoutRef = useRef(null);
  const [deleteMode, setDeleteMode] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [scopedEditKey, setScopedEditKey] = useState(null);
  const [scopedDeleteKey, setScopedDeleteKey] = useState(null);
  const [editingTodo, setEditingTodo] = useState(null);
  const [showAllDayEvents, setShowAllDayEvents] = useState(false);

  const toastTimer = useRef(null);
  const toastAnim = useRef(new Animated.Value(0)).current;
  // dragX = carousel row translateX: 0 = Schedule centred, -pageWidth = Assignments centred.
  // View switches swish the row between these resting offsets
  // (settleCarouselTo) with input locked during the slide; at rest
  // the inactive page is hidden, so nothing peeks or overlaps.
  const dragX = useRef(new Animated.Value(0)).current;
  // sw219: normalized display-order page progress (0..2) shared
  // with the top pill. The dragX listener below mirrors every
  // carousel write (body drags, tap switches, settles, snaps)
  // into it, so the pill thumb tracks the pages in real time;
  // pill drags write dragX directly (see handlePillDrag*), which
  // feeds back through the same listener without a fight.
  const pagerProgress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const id = dragX.addListener(({ value }) => {
      const w = Math.round(pageWidthRef.current);
      if (w > 0) {
        pagerProgress.setValue(Math.max(0, Math.min(2, -value / w)));
      }
    });
    return () => dragX.removeListener(id);
  }, [dragX, pagerProgress]);
  // Blue + FAB press feel: scale springs down to 0.92 on press
  // (low-damping spring), overshoots to 1.05 on release, then
  // settles at 1.0; the shadow grows while pressed. These presets
  // live in src/utils/motion.js and now drive every expand
  // animation in the app, so the whole UI grows with this feel.
  const fabScaleAnim = useRef(new Animated.Value(1)).current;
  // No animated shadow: the old JS-driven shadow interpolations were
  // rebuilt on every render, so opening an editor (a full App
  // re-render) reconnected them mid-press and the + visibly flickered.
  // The static shadow in styles.fab/shadow.fab stays constant now.
  // NOTE: the press feel is pure decoration — a throw inside it (e.g.
  // an Animated native-driver connection failing on iOS) must never
  // cancel the Pressable's own onPress, which read as a dead + button.
  const handleFabPressIn = useCallback(() => {
    try {
      fabScaleAnim.stopAnimation();
      Animated.spring(fabScaleAnim, {
        toValue: 0.92,
        ...FAB_PRESS_IN_SPRING,
        useNativeDriver: true,
      }).start();
    } catch (e) {
      // Press feel failed; the press itself still counts.
    }
  }, [fabScaleAnim]);
  const handleFabPressOut = useCallback(() => {
    try {
      fabScaleAnim.stopAnimation();
      animatePressRelease(fabScaleAnim).start();
    } catch (e) {
      // Press feel failed; the press itself still counts.
    }
  }, [fabScaleAnim]);

  // Cross-page assignment drag triggers: while a row drag is locked
  // to Assignments (top zone), reaching into the top-left Schedule
  // zone moves the page to Schedule automatically; reaching into
  // the top-right Assignments zone moves back. The drop date is
  // reported by the Schedule calendar (see WeekCalendar).
  useEffect(
    () =>
      subscribeTodoDragPointer(() => {
        const s = getTodoDragSession();
        if (!s.active) {
          fabRectRef.current = null;
          if (fabHoverRef.current) {
            fabHoverRef.current = false;
            setFabDragHover(false);
          }
          return;
        }
        if (s.pointerX == null || s.pointerY == null) return;
        const topZone = insets.top + 96;
        // Dragging the row hamburger into the Schedule side flips the
        // page mid-drag: reaching the Schedule-side screen edge (or
        // that side's top zone) goes to Schedule, the Tasks side
        // comes back — the finger never leaves the handle. Which
        // side Schedule is on follows the page order (Tasks-first
        // puts Schedule on the right).
        const scheduleOnRight = !scheduleFirstRef.current;
        const inScheduleZone = scheduleOnRight
          ? (s.pointerY <= topZone && s.pointerX >= width / 2) ||
            s.pointerX >= width - 64
          : (s.pointerY <= topZone && s.pointerX < width / 2) ||
            s.pointerX <= 64;
        const inTodosZone = scheduleOnRight
          ? (s.pointerY <= topZone && s.pointerX < width / 2) ||
            s.pointerX <= 64
          : (s.pointerY <= topZone && s.pointerX >= width / 2) ||
            s.pointerX >= width - 64;
        // Edit-mode drags move between categories only, so the
        // page never flips to Schedule mid-drag (matches the
        // !editMode gates in TodoCard's drop handling).
        const editDragActive =
          !s.allowCrossCategory &&
          (editModeRef.current || scopedEditKeyRef.current);
        if (
          !editDragActive &&
          !s.crossedPage &&
          activeViewRef.current === 'todos' &&
          inScheduleZone
        ) {
          setTodoDragCrossPage('schedule');
          switchViewRef.current('schedule');
        } else if (
          !editDragActive &&
          s.crossedPage === 'schedule' &&
          activeViewRef.current === 'schedule' &&
          inTodosZone
        ) {
          setTodoDragCrossPage(null);
          switchViewRef.current('todos');
        }
        // Blue + drop target while carrying the row over Schedule:
        // hovering it springs the FAB up and marks the drop, which
        // adds the event on the date currently on screen.
        if (!editDragActive && getTodoDragSession().crossedPage === 'schedule') {
          if (!fabRectRef.current) {
            fabRef.current?.measureInWindow?.((x, y, w, h) => {
              if (w > 0 && h > 0) {
                fabRectRef.current = { x, y, width: w, height: h };
              }
            });
          }
          const r = fabRectRef.current;
          const overFab = r
            ? s.pointerX >= r.x - 14 &&
              s.pointerX <= r.x + r.width + 14 &&
              s.pointerY >= r.y - 14 &&
              s.pointerY <= r.y + r.height + 14
            : false;
          setTodoDragHoverFab(overFab, selectedISORef.current);
          if (fabHoverRef.current !== overFab) {
            fabHoverRef.current = overFab;
            setFabDragHover(overFab);
          }
        } else if (fabHoverRef.current) {
          fabHoverRef.current = false;
          setFabDragHover(false);
          setTodoDragHoverFab(false, null);
        }
      }),
    // insets/width only re-subscribe the listener; refs do the rest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [insets.top, width],
  );
  const dragSwitchedRef = useRef(false);
  // Week-change slide animation for the week card.
  const weekSlide = useRef(new Animated.Value(0)).current;
  const prevWeekStartRef = useRef(weekStart);
  const dragTargetRef = useRef(0);
  const dragCurrentRef = useRef(0);
  // sw215: true while a finger/mouse page-drag owns the
  // carousel row. The settle safety timer (below) must not
  // snap the row mid-drag; the drag's own release settles it.
  const carouselDragActiveRef = useRef(false);
  const dragRafRef = useRef(null);
  const prevViewRef = useRef('schedule');
  const pendingEventIdRef = useRef(null);
  const touchStartRef = useRef(null);
  // Tagged at touch start when a child surface (bottom pill,
  // timer wheels) seized the page-drag lock during capture:
  // such gestures must never page the outer carousel on release.
  const lockedGestureRef = useRef(false);
  // Month/year swipe: the label's window rect (cached via
  // measureInWindow) decides whether a gesture that starts on it
  // pages the month instead of switching Schedule<->Tasks. The
  // page-swipe handlers check monthGestureRef before claiming.
  const monthNavRef = useRef(null);
  const monthNavRectRef = useRef(null);
  // Month-swipe zone: only touches starting INSIDE the schedule
  // calendar container (the week card holding the month label,
  // week strip and month grid) page the month. Swipes starting
  // anywhere else on Schedule (the day section below included)
  // go to the Tasks page instead. The container tags its own
  // physical touches during touch-start capture (markMonthGesture
  // below), so a sideways swipe starting inside pages the month
  // smoothly instead of being grabbed by the page swipe - no rect
  // hit-testing needed on device. The rects remain as a web
  // fallback for the label/container area.
  const monthZoneStampRef = useRef(null);
  const weekCardRef = useRef(null);
  const weekCardRectRef = useRef(null);
  const monthGestureRef = useRef(false);
  // True when the current tagged gesture started on the
  // month/year label specifically: sideways swipes there step
  // the selected DAY (left -> next date, right -> previous)
  // instead of paging the month.
  const labelGestureRef = useRef(false);
  // Set when the container PanResponder already paged the month
  // during the swipe move, so the release handler doesn't page twice.
  const monthPagedRef = useRef(false);
  // True while the month label's swish slide runs (locked, like the
  // page swish): month gestures are ignored until it lands.
  const monthSwishRef = useRef(false);
  // Month-swipe zone: any touch starting inside the container is
  // tagged immediately (markMonthGesture in touch-start capture),
  // so a sideways swipe pages the month at once - no dwell -
  // decided purely by where the swipe STARTED. Swipes starting
  // anywhere outside the container belong to the page swipe, so
  // the month zone never locks the user in.
  const monthWheelAccRef = useRef(0);
  const measureMonthNav = useCallback(() => {
    const measure = (ref, store) => {
      ref.current?.measureInWindow?.((x, y, w, h) => {
        if (w > 0 && h > 0) {
          store.current = { x, y, width: w, height: h };
        }
      });
    };
    measure(monthNavRef, monthNavRectRef);
    measure(weekCardRef, weekCardRectRef);
  }, []);
  const pointInRect = (r, x, y) =>
    !!r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  useEffect(() => {
    measureMonthNav();
  }, [measureMonthNav, pageInnerWidth, calendarOpen, activeView, scheduleFirst]);
  const pendingBuildRef = useRef(null);
  const reloadTimerRef = useRef(null);
  const eventEditorOpenRef = useRef(false);
  const editModeRef = useRef(false);
  const scopedEditKeyRef = useRef(null);
  const todoEditorOpenRef = useRef(false);
  const quickAddOpenRef = useRef(false);
  const newCategoryOpenRef = useRef(false);
  const settingsRowRef = useRef(null);
  const settingsOriginRef = useRef(null);
  const minigamesRowRef = useRef(null);
  const minigamesOriginRef = useRef(null);
  eventEditorOpenRef.current = eventEditorOpen;
  editModeRef.current = editMode;
  scopedEditKeyRef.current = scopedEditKey;
  todoEditorOpenRef.current = todoEditorOpen;
  quickAddOpenRef.current = quickAddOpen;
  newCategoryOpenRef.current = newCategoryOpen;

  // sw151: while a creator sheet is open (new category via its
  // FAB, quick-add / event editor via the blue +, todo editor),
  // the screen behind must not move: block the AppShell page
  // swipe and lock document scrolling (web rubber-banding).
  // The sheets' own inner scrollers stay usable.
  const creatorSheetOpen = newCategoryOpen || quickAddOpen || eventEditorOpen || todoEditorOpen || quickEditEvent !== null;
  useEffect(() => {
    setPageDragLocked(creatorSheetOpen);
    setBackgroundScrollLocked(creatorSheetOpen);
    return () => {
      setPageDragLocked(false);
      setBackgroundScrollLocked(false);
    };
  }, [creatorSheetOpen]);

  const {
    events,
    status: eventStatus,
    notice: eventNotice,
    refresh: refreshEvents,
    addEvent,
    editEvent,
    removeEvent,
    removeEventGroup,
  } = useEvents();

  const {
    todos,
    status: todoStatus,
    notice: todoNotice,
    refresh: refreshTodos,
    addTodo,
    toggleTodo,
    editTodo,
    removeTodo,
    activate: activateTodos,
  } = useTodos({ lazy: true });

  // Startup screen preference: applied once before the first paint
  // settles, so choosing Tasks lands straight on that page
  // (carousel offset set directly, no slide-across flash).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await readAppSettings();
      if (!cancelled) {
        const pref = saved.startView === 'todos' ? 'todos' : 'schedule';
        setStartView(pref);
        appSettingsRef.current = saved;
        setAppSettings(saved);
        if (pref === 'todos') {
          // Tasks-first layout: flip the order ref synchronously so
          // the resting offset computed below is already correct
          // (the tasks page rests at 0 when it sits on the left).
          scheduleFirstRef.current = false;
          activateTodos();
          const rest = restingXFor('todos');
          dragTargetRef.current = rest;
          dragCurrentRef.current = rest;
          dragX.setValue(rest);
          prevViewRef.current = 'todos';
          setActiveView('todos');
        }
        setStartupViewLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activateTodos]);

  // Saved categories persist permanently — boxes stay even with no
  // assignments under them. Loaded once, persisted on change, and every
  // category seen on a real assignment joins the registry so its box
  // remains (in place) after its last assignment is deleted.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await readEmptyCategories();
      if (!cancelled) {
        setSavedCategories(saved);
        setSavedCategoriesLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!savedCategoriesLoaded) return;
    writeEmptyCategories(savedCategories);
  }, [savedCategories, savedCategoriesLoaded]);

  // Manual per-category task order (dragged via the row hamburger
  // handles): loaded once, persisted on change.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await readTodoOrder();
      if (!cancelled) {
        setTodoOrder(saved);
        setTodoOrderLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!todoOrderLoaded) return;
    writeTodoOrder(todoOrder);
  }, [todoOrder, todoOrderLoaded]);

  useEffect(() => {
    if (!savedCategoriesLoaded) return;
    setSavedCategories((prev) => {
      const seen = new Set(prev.map((item) => item.key));
      const additions = [];
      for (const todo of todos) {
        const key = categoryKey(todo.category);
        if (!seen.has(key)) {
          seen.add(key);
          additions.push({ key, category: todo.category, colorKey: todo.color });
        }
      }
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
  }, [todos, savedCategoriesLoaded]);

  const showToast = useCallback((message) => {
    toastAnim.stopAnimation();
    setToast(message);
    toastAnim.setValue(0);
    Animated.timing(toastAnim, {
      toValue: 1,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => {
      Animated.timing(toastAnim, {
        toValue: 0,
        duration: 220,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setToast('');
      });
    }, 3200);
  }, [toastAnim]);

  const switchView = useCallback(
    (view) => {
      // Locked while a swish is running: no queueing page flips.
      if (swishingRef.current) return;
      if (view === 'todos') activateTodos();
      if (view !== activeView) {
        // Start the lock in this same tick so both pages render
        // visible for the slide (no blank frame before it begins).
        swishingRef.current = true;
        setSwishing(true);
      }
      setActiveView(view);
      closeMenu();
      setSearchQuery('');
      if (view !== 'todos') {
        setDeleteMode(false);
        setEditMode(false);
        setScopedEditKey(null);
        setScopedDeleteKey(null);
      }
    },
    [activeView, activateTodos],
  );

  // Tapping a Capacitor local notification brings the user
  // straight to the alarm: Timer page + fired-alarm banner for
  // alarms, Timer page for timers. The plugin retains the tap
  // event until a listener attaches, so cold-start taps (app
  // opened FROM the notification) land here too.
  useEffect(() => {
    return onLocalNotificationTap((evt) => {
      const extra = evt?.notification?.extra || evt?.extra || {};
      if (extra.kind === 'alarm') {
        setFiredAlarm({
          alarmId: extra.alarmId ?? null,
          hour: typeof extra.hour === 'number' ? extra.hour : null,
          minute: typeof extra.minute === 'number' ? extra.minute : null,
          period: extra.period || null,
          label: extra.label || evt?.notification?.title || 'Alarm',
          snoozeMinutes: typeof extra.snoozeMinutes === 'number' ? extra.snoozeMinutes : 5,
          snoozeOn: extra.snoozeOn !== false,
        });
      }
      switchViewRef.current?.('timer');
    });
  }, []);

  // A scheduled notification arriving while the app is OPEN:
  // cancel the rest of its 3-second burst (the user is already
  // here) and loop the Web Audio tone until Dismiss/Close.
  useEffect(() => {
    return onLocalNotificationReceived((evt) => {
      const n = evt?.notification || evt || {};
      const extra = n.extra || {};
      if (extra.kind === 'test') return;
      cancelRemainingBurst(extra).catch(() => {});
      startAlarmChime(extra.label || n.title || 'Alarm', extra.soundName);
    });
  }, []);

  // sw222: closing the menu just flips menuOpen; the effect below
  // morphs the arrow back into bars and unmounts the rail once its
  // exit animation finishes.
  const closeMenu = useCallback(() => {
    setMenuOpen(false);
  }, []);

  // sw224: smooth rail-to-sheet handoff. The rail is a plain view
  // (not a Modal), so a tapped icon now presents its sheet in the
  // SAME frame the rail starts closing: the rail collapses (180ms)
  // while the sheet springs up in parallel, instead of the old
  // queue that waited ~300ms and then popped the sheet in. The
  // queue itself only ever existed for the long-gone popover
  // Modal's dismissal collision, which cannot happen here.
  const presentAfterMenuClose = useCallback((present) => {
    present();
  }, []);

  // Restore Data icon in the menu rail: opens the Restore Data
  // sheet (paste-text box) while the rail closes in parallel.
  const handlePressRestoreMenuRow = useCallback(() => {
    closeMenu();
    presentAfterMenuClose(() => setRestoreOpen(true));
  }, [closeMenu, presentAfterMenuClose]);
  const restoreRowPress = useInstantPress(handlePressRestoreMenuRow);

  // Minigames icon in the menu rail (below Restore Data): morphs
  // into the Minigames hub from this icon's rect, exactly like the
  // Settings icon morphs into Main Settings. Opens from the
  // layout-cached icon rect while the rail closes in parallel.
  const handlePressMinigamesMenuRow = useCallback(() => {
    setMinigamesOrigin(
      minigamesOriginRef.current || { x: 22, y: 120, width: 208, height: 36 },
    );
    closeMenu();
    presentAfterMenuClose(() => setMinigamesOpen(true));
  }, [closeMenu, presentAfterMenuClose]);
  const minigamesRowPress = useInstantPress(handlePressMinigamesMenuRow);

  // Storage Wars opens from inside the Minigames hub; present its
  // modal only after the hub's own modal has fully collapsed and
  // unmounted (260ms close animation), so on iOS the game modal
  // never presents over a still-dismissing modal.
  const handleOpenStorageWars = useCallback(() => {
    setTimeout(() => setStorageWarsOpen(true), 400);
  }, []);

  const handlePressSettingsMenuRow = useCallback(() => {
    // Open from the layout-cached icon rect (refreshed by the
    // icon's onLayout while the rail is up). Measuring again here
    // raced the rail's dismissal and could overwrite the origin
    // with the exiting panel's frame.
    setSettingsOrigin(
      settingsOriginRef.current || { x: 22, y: 120, width: 208, height: 36 },
    );
    closeMenu();
    presentAfterMenuClose(() => setSettingsOpen(true));
  }, [closeMenu, presentAfterMenuClose]);
  const settingsRowPress = useInstantPress(handlePressSettingsMenuRow);

  const toggleMenu = useCallback(() => {
    setMenuOpen((prev) => !prev);
  }, []);
  // Header/menu icon buttons fire on press-in - no release delay.
  const hamburgerPress = useInstantPress(toggleMenu);

  // sw222: morph + rail entrance/exit. Opening springs the shared
  // value to 1 (native driver: bars rotate/translate, rail scales
  // and fades in from the button) and staggers the rail icons.
  // Closing runs it back to 0 and unmounts the rail on finish, so
  // tapping the button, tapping outside, or picking an icon all
  // collapse the rail and morph the arrow back into bars.
  useEffect(() => {
    if (menuOpen) {
      setMenuRailMounted(true);
      Animated.timing(menuMorphAnim, {
        toValue: 1,
        duration: 280,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      menuRailItemAnims.forEach((value) => value.setValue(0));
      Animated.stagger(
        45,
        menuRailItemAnims.map((value) =>
          Animated.timing(value, {
            toValue: 1,
            duration: 180,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
        ),
      ).start();
    } else {
      Animated.timing(menuMorphAnim, {
        toValue: 0,
        duration: 180,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMenuRailMounted(false);
      });
    }
  }, [menuOpen, menuMorphAnim, menuRailItemAnims]);

  const toggleSearch = useCallback(() => {
    if (searchOpen) {
      // Closing search (X, search icon, or a tap on the page behind
      // it) also closes the keyboard with the field.
      dismissKeyboard();
      setSearchQuery('');
      setSearchOpen(false);
      Animated.timing(searchAnim, {
        toValue: 0,
        // sw172: shorter, subtler exit to match the calmer entrance.
        duration: 140,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) setSearchMounted(false);
      });
    } else {
      setSearchOpen(true);
      setSearchMounted(true);
      // sw177: slightly springy entrance again — a well-damped
      // spring (zeta ~0.68, ~5% overshoot) so the bar grows a
      // touch past full width and settles, without the old FAB
      // spring's big pop/overshoot that sw172 removed.
      Animated.spring(searchAnim, {
        toValue: 1,
        stiffness: 320,
        damping: 23,
        mass: 0.9,
        useNativeDriver: false,
      }).start();
    }
  }, [searchOpen, searchAnim]);
  const searchPress = useInstantPress(toggleSearch);
  const closeSearchPress = useInstantPress(toggleSearch);

  const enableEditMode = useCallback(() => {
    setEditMode(true);
    setDeleteMode(false);
    setScopedEditKey(null);
    setScopedDeleteKey(null);
  }, []);

  const enableDeleteMode = useCallback(() => {
    setDeleteMode((prev) => !prev);
    setEditMode(false);
    setScopedEditKey(null);
    setScopedDeleteKey(null);
  }, []);

  // Per-category settings (gear beside a box's +): edit mode scoped
  // to just that category's rows. Delete there removes the whole
  // category (see handleDeleteCategory) instead of entering
  // delete mode.
  const enterScopedEdit = useCallback((categoryKeyValue) => {
    setScopedEditKey(categoryKeyValue);
    setScopedDeleteKey(null);
    setEditMode(false);
    setDeleteMode(false);
  }, []);

  // sw221: gear Delete no longer deletes the category outright
  // - it ENTERS delete mode scoped to that category (bar,
  // header trash and red-X rows, sw220), mirroring gear Edit.
  // Deleting the whole category now happens from the header
  // trash inside the mode (handleDeleteCategory).
  const enterScopedDelete = useCallback((categoryKeyValue) => {
    setScopedDeleteKey(categoryKeyValue);
    setScopedEditKey(null);
    setEditMode(false);
    setDeleteMode(false);
  }, []);

  // sw173: Done in edit mode pops (compress -> overshoot ->
  // settle, ~230ms total) and only then exits edit mode, so the
  // pop is actually visible before the row unmounts.
  const handleEditDonePress = useCallback(() => {
    if (editDonePopBusyRef.current) return;
    editDonePopBusyRef.current = true;
    const finish = () => {
      editDonePopBusyRef.current = false;
      editDonePopAnim.setValue(1);
      setEditMode(false);
      setScopedEditKey(null);
    };
    try {
      editDonePopAnim.stopAnimation();
      Animated.sequence([
        Animated.timing(editDonePopAnim, {
          toValue: 0.88,
          duration: 65,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(editDonePopAnim, {
          toValue: 1.09,
          duration: 85,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(editDonePopAnim, {
          toValue: 1,
          duration: 80,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) finish();
        else {
          editDonePopBusyRef.current = false;
          editDonePopAnim.setValue(1);
        }
      });
    } catch (e) {
      finish();
    }
  }, [editDonePopAnim]);

  // sw220: Done in delete mode pops exactly like edit mode's
  // Done, then exits delete mode (the modes are mutually
  // exclusive, so the shared pop anim/busy guard is safe).
  const handleDeleteDonePress = useCallback(() => {
    if (editDonePopBusyRef.current) return;
    editDonePopBusyRef.current = true;
    const finish = () => {
      editDonePopBusyRef.current = false;
      editDonePopAnim.setValue(1);
      setDeleteMode(false);
      setScopedDeleteKey(null);
    };
    try {
      editDonePopAnim.stopAnimation();
      Animated.sequence([
        Animated.timing(editDonePopAnim, {
          toValue: 0.88,
          duration: 65,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(editDonePopAnim, {
          toValue: 1.09,
          duration: 85,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
        Animated.timing(editDonePopAnim, {
          toValue: 1,
          duration: 80,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) finish();
        else {
          editDonePopBusyRef.current = false;
          editDonePopAnim.setValue(1);
        }
      });
    } catch (e) {
      finish();
    }
  }, [editDonePopAnim]);

  // Each time edit mode appears, the "Edit Mode + Done" row drops
  // down from behind the top pill (see editModeRow in render).
  const editModeVisible = editMode || Boolean(scopedEditKey);
  useEffect(() => {
    if (!editModeVisible) return;
    editDonePopAnim.setValue(1);
    editDonePopBusyRef.current = false;
    editModeDropAnim.setValue(0);
    // sw224: the mode bar springs in on the shared sheet spring.
    Animated.spring(editModeDropAnim, {
      toValue: 1,
      ...SHEET_SLIDE_SPRING,
      useNativeDriver: true,
    }).start();
  }, [editModeVisible, editModeDropAnim, editDonePopAnim]);

  // sw220: same drop-in for the Delete Mode row.
  const deleteModeVisible = deleteMode || Boolean(scopedDeleteKey);
  useEffect(() => {
    if (!deleteModeVisible) return;
    editDonePopAnim.setValue(1);
    editDonePopBusyRef.current = false;
    deleteModeDropAnim.setValue(0);
    // sw224: same sheet-spring entrance as the Edit Mode bar.
    Animated.spring(deleteModeDropAnim, {
      toValue: 1,
      ...SHEET_SLIDE_SPRING,
      useNativeDriver: true,
    }).start();
  }, [deleteModeVisible, deleteModeDropAnim, editDonePopAnim]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;

    const style = document.createElement('style');
    style.id = 'app-no-select';
    style.textContent = `
      body, #root { -webkit-touch-callout: none; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif; background: #000; }
      body * { -webkit-user-select: none; user-select: none; }
      input, textarea, [contenteditable] {
        -webkit-user-select: text !important;
        user-select: text !important;
      }
      input:focus, textarea:focus { outline: none !important; }
    `;
    document.head.appendChild(style);

    // No right-click anywhere in the app (Storage Wars included):
    // capture phase so nothing can claim the event first, and no
    // exemptions - not even text inputs.
    const onContextMenu = (event) => {
      event.preventDefault();
    };
    document.addEventListener('contextmenu', onContextMenu, true);

    return () => {
      style.remove();
      document.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, []);

  /* Temporary "new build is live" banner: shown once per build tag. */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const seen = await AsyncStorage.getItem(BUILD_STORAGE_KEY);
        if (seen !== BUILD_TAG) {
          await AsyncStorage.setItem(BUILD_STORAGE_KEY, BUILD_TAG);
          if (!cancelled) setShowLiveUpdate(true);
        }
      } catch (e) {
        // Storage unavailable: still announce this session's build once.
        if (!cancelled) setShowLiveUpdate(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const dismissLiveUpdate = useCallback(() => setShowLiveUpdate(false), []);

  /* Live-apply new builds without reopening (web): poll the published
     build tag; when it differs from this page's build, show the
     "Changes applied" pill and reload into the new build. Reload is
     deferred while an editor is open so unsaved typing is not lost. */
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof fetch === 'undefined' || typeof window === 'undefined') {
      return undefined;
    }
    let cancelled = false;

    const checkForNewBuild = async () => {
      if (cancelled || pendingBuildRef.current) return;
      try {
        const res = await fetch(`build-info.json?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = await res.json();
        const serverTag = data && data.tag;
        if (!serverTag || serverTag === BUILD_TAG) return;

        pendingBuildRef.current = serverTag;

        // Only reload once the new build is actually being served: the
        // served index must point at a different bundle, and that bundle
        // must answer. (An export can publish build-info.json a moment
        // before the bundle itself is written.)
        let ready = false;
        try {
          const html = await (await fetch('/', { cache: 'no-store' })).text();
          const served = html.match(/\/_expo\/static\/js\/web\/[^"]+\.js/);
          const scriptEl = document.querySelector(
            'script[src*="_expo/static/js/web"]',
          );
          const currentPath = scriptEl ? new URL(scriptEl.src).pathname : null;
          if (served && (!currentPath || served[0] !== currentPath)) {
            const bundleRes = await fetch(served[0], {
              cache: 'no-store',
              method: 'HEAD',
            });
            ready = bundleRes.ok;
          }
        } catch (e) {
          ready = false;
        }
        if (!ready) {
          pendingBuildRef.current = null;
          return;
        }

        // Avoid reload loops if a stale cached page somehow sticks around.
        try {
          const key = `ischedule.autoReload.${serverTag}`;
          const last = Number(sessionStorage.getItem(key) || 0);
          if (Date.now() - last < 20000) {
            pendingBuildRef.current = null;
            return;
          }
          sessionStorage.setItem(key, String(Date.now()));
        } catch (e) {
          // sessionStorage unavailable: proceed without the loop guard.
        }

        // Reload into the new build first. The "Changes applied" pill is
        // shown by the new page itself (its build-tag check on load), so
        // it only appears after the change is actually applied, and it
        // stays up for its full 5 seconds there. Reloading is deferred
        // while an editor is open so unsaved typing is not lost.
        // sw226: this reload is storage-neutral — it never
        // renames, bumps, clears, or rewrites any AsyncStorage
        // key, so events/tasks/categories/settings/alarms/
        // timers/Storage Wars progress survive every live
        // update on the installed app. (The build-tag marker
        // under @ischedule/buildTag/v1 only drives the
        // "Changes applied" pill; it holds no user data.)
        const tryReload = () => {
          if (cancelled) return;
          if (eventEditorOpenRef.current || todoEditorOpenRef.current || quickAddOpenRef.current || newCategoryOpenRef.current) {
            reloadTimerRef.current = setTimeout(tryReload, 1000);
            return;
          }
          window.location.reload();
        };
        tryReload();
      } catch (e) {
        pendingBuildRef.current = null;
        // Offline or endpoint missing: keep polling quietly.
      }
    };

    const intervalId = setInterval(checkForNewBuild, 3000);
    const initialTimer = setTimeout(checkForNewBuild, 1500);
    const checkWhenVisible = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkForNewBuild();
      }
    };
    document.addEventListener('visibilitychange', checkWhenVisible);
    window.addEventListener('focus', checkWhenVisible);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
      clearTimeout(initialTimer);
      document.removeEventListener('visibilitychange', checkWhenVisible);
      window.removeEventListener('focus', checkWhenVisible);
      if (reloadTimerRef.current) clearTimeout(reloadTimerRef.current);
    };
  }, []);

  /* Swipe left/right anywhere on the page to slide between views. */
  const handleViewTouchStart = useCallback((event) => {
    const touch =
      event.nativeEvent.touches?.[0] || event.nativeEvent.changedTouches?.[0];
    if (touch) {
      const x = touch.pageX ?? touch.locationX ?? 0;
      const y = touch.pageY ?? touch.locationY ?? 0;
      touchStartRef.current = { x, y };
      monthPagedRef.current = false;
      lockedGestureRef.current = isPageDragLocked();
      dragSwitchedRef.current = false;
      // A gesture starting inside the schedule container (dates
      // or the month/year label) pages months, not views: both
      // tag the flag during touch-start capture above (the label
      // also stamps its timestamp), and the flag is cleared on
      // every touch end, so a set flag here came from this touch.
      const ts = event.nativeEvent.timestamp;
      monthGestureRef.current =
        monthGestureRef.current ||
        (ts != null && monthZoneStampRef.current === ts);
      // Refresh the cached rects for the next gesture either way.
      measureMonthNav();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleViewTouchEnd = useCallback(
    (event) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      const wasMonthGesture = monthGestureRef.current;
      const wasLabelGesture = labelGestureRef.current;
      const wasLockedGesture = lockedGestureRef.current;
      monthGestureRef.current = false;
      labelGestureRef.current = false;
      lockedGestureRef.current = false;
      monthZoneStampRef.current = null;
      if (!start || dragSwitchedRef.current || swishingRef.current) return;
      // Gestures that began under the page-drag lock (bottom pill
      // drags, timer wheels) belong to that surface and must
      // never page the carousel. The pill bar unlocks on its own
      // touch-end during bubbling - before this handler runs -
      // so the lock is read from the start-of-touch tag above,
      // with the live lock as a secondary check.
      if (wasLockedGesture || isPageDragLocked()) return;

      const touch =
        event.nativeEvent.changedTouches?.[0] || event.nativeEvent.touches?.[0];
      if (!touch) return;

      const dx = (touch.pageX ?? touch.locationX ?? start.x) - start.x;
      const dy = (touch.pageY ?? touch.locationY ?? start.y) - start.y;
      // A swipe that STARTED inside the schedule container pages
      // the month (left -> next, right -> previous); never a page
      // switch. (Decided by the start tag, not the finger's
      // current position - measured rects can be stale after a
      // page flip and must not override where the swipe began.)
      // Swipes that started on the month/year label step the
      // selected day instead (left -> next date).
      if (wasMonthGesture) {
        if (
          !monthPagedRef.current &&
          !monthSwishRef.current &&
          Math.abs(dx) > 28 &&
          Math.abs(dx) > Math.abs(dy)
        ) {
          if (wasLabelGesture) {
            stepSelectedDayRef.current?.(dx < 0 ? 1 : -1);
          } else {
            goCalendarMonthRef.current?.(dx < 0 ? 1 : -1);
          }
        }
        monthPagedRef.current = false;
        return;
      }
      if (Math.abs(dx) < 64 || Math.abs(dy) > Math.abs(dx) * 0.5) return;

      // Swipe left brings in the page on the right, swipe right the
      // page on the left (neighbour in the current page order:
      // Schedule <-> Tasks <-> Timer, the first two swapped when
      // the starting screen is Tasks). Month gestures already
      // returned above.
      const currentView = activeViewRef.current;
      const order = scheduleFirstRef.current
        ? ['schedule', 'todos', 'timer']
        : ['todos', 'schedule', 'timer'];
      const idx = order.indexOf(currentView);
      const swipeTarget =
        dx < 0 ? order[idx + 1] || null : order[idx - 1] || null;
      switchView(swipeTarget || currentView);
    },
    [switchView],
  );

  const switchViewRef = useRef(switchView);
  useEffect(() => {
    switchViewRef.current = switchView;
  }, [switchView]);

  const activeViewRef = useRef(activeView);
  useEffect(() => {
    activeViewRef.current = activeView;
  }, [activeView]);

  // Physical-touch month tagging: the schedule calendar container
  // and the selected-day/"Nothing scheduled" section tag touches
  // that start inside them during the capture phase, before any
  // move negotiation - so a left/right swipe there pages the month
  // on release (handled in handleViewTouchEnd / the mouse-drag
  // path), and nothing inside those containers treats the swipe as
  // a grab. The timestamp stamp lets the root touch handler match
  // the capture to its own touch-start for the same gesture.
  const markMonthGesture = useCallback(() => {
    if (activeViewRef.current !== 'schedule') return;
    // Tagged on the spot: a sideways swipe starting anywhere in
    // the container pages the month immediately (the page swipe
    // declines gestures with this flag set). The decision is by
    // the swipe's START point only - no measured rects - so a
    // stale rect after a page flip can never send an inside
    // swipe to Tasks. Swipes starting outside still flip pages.
    // (The label's own capture runs after this one and re-tags
    // label swipes as day-steps via labelGestureRef.)
    monthGestureRef.current = true;
    labelGestureRef.current = false;
  }, []);

  // The month/year label tags the same way (plus the timestamp
  // stamp so the root touch handler adopts the flag).
  const markMonthLabelGesture = useCallback((event) => {
    if (activeViewRef.current !== 'schedule') return;
    monthGestureRef.current = true;
    // Label swipes step the selected day, not the month.
    labelGestureRef.current = true;
    monthZoneStampRef.current =
      event?.nativeEvent?.timestamp ?? event?.timeStamp ?? null;
  }, []);

  // Neighbouring pages in the current order (Schedule-first:
  // Schedule -> Tasks -> Timer; Tasks-first swaps the first two
  // and Timer stays last on the right). Swipe left (dx < 0) brings
  // in the page on the right; swipe right brings in the page on
  // the left.
  const pageOrder = () =>
    scheduleFirstRef.current
      ? ['schedule', 'todos', 'timer']
      : ['todos', 'schedule', 'timer'];
  const pageOnRight = (view) => {
    const order = pageOrder();
    const i = order.indexOf(view);
    return i >= 0 && i < order.length - 1 ? order[i + 1] : null;
  };
  const pageOnLeft = (view) => {
    const order = pageOrder();
    const i = order.indexOf(view);
    return i > 0 ? order[i - 1] : null;
  };

  const restingXFor = useCallback(
    // Rounded to whole pixels: a fractional page width left a
    // sub-pixel sliver of the other page visible at the edge.
    // Page i in the current order rests at -i * pageWidth.
    (view) => {
      const order = scheduleFirstRef.current
        ? ['schedule', 'todos', 'timer']
        : ['todos', 'schedule', 'timer'];
      const index = Math.max(0, order.indexOf(view));
      return -index * Math.round(pageWidthRef.current);
    },
    [],
  );

  const stopDragSmoothing = useCallback(() => {
    if (dragRafRef.current != null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(dragRafRef.current);
    }
    dragRafRef.current = null;
  }, []);

  // Smooth swish to a resting offset, with the screen locked while
  // it runs: switchView and the swipe handlers ignore input until
  // the slide lands (see the swishing guards). A safety timeout
  // releases the lock even if the animation is interrupted.
  const settleCarouselTo = useCallback(
    (targetX, duration = 320) => {
      stopDragSmoothing();
      // Never let two settles fight over dragX: a fresh settle
      // wins outright (competing timings flicker the whole
      // screen between curves - the Timer -> Tasks breakage).
      dragX.stopAnimation();
      dragTargetRef.current = targetX;
      if (dragCurrentRef.current === targetX && !swishingRef.current) {
        dragX.setValue(targetX);
        return;
      }
      if (swishingTimeoutRef.current) {
        clearTimeout(swishingTimeoutRef.current);
        swishingTimeoutRef.current = null;
      }
      // One smooth settle, single writer (sw117 proper pager):
      // finger-follow during the drag, this timing on release.
      // stopAnimation above + the handled-gesture tags
      // (sw109/sw110) mean nothing else ever writes dragX.
      swishingRef.current = true;
      setSwishing(true);
      const endSwish = () => {
        if (swishingTimeoutRef.current) {
          clearTimeout(swishingTimeoutRef.current);
          swishingTimeoutRef.current = null;
        }
        swishingRef.current = false;
        setSwishing(false);
      };
      const startX = dragX.__getValue ? dragX.__getValue() : dragCurrentRef.current;
      const settleDuration =
        pageInnerWidth > 0
          ? Math.max(120, Math.min(duration, Math.round((duration * Math.abs(targetX - startX)) / pageInnerWidth)))
          : duration;
      Animated.timing(dragX, {
        toValue: targetX,
        duration: settleDuration,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }).start(({ finished }) => {
        if (finished) {
          dragCurrentRef.current = targetX;
          endSwish();
        }
      });
      // sw215: if the timing above was killed without finishing
      // (a competing gesture's stopAnimation) and no newer
      // settle replaced it, this timeout is the only thing left
      // - landing the row exactly on its target instead of
      // leaving it frozen mid-slide. Skipped while a finger or
      // mouse drag owns the row: that drag's release settles.
      swishingTimeoutRef.current = setTimeout(() => {
        if (!carouselDragActiveRef.current) {
          const cur = dragX.__getValue ? dragX.__getValue() : dragCurrentRef.current;
          if (cur !== targetX) {
            dragX.setValue(targetX);
            dragCurrentRef.current = targetX;
            dragTargetRef.current = targetX;
          }
        }
        endSwish();
      }, settleDuration + 250);
    },
    [dragX, stopDragSmoothing],
  );

  const settleDragToCenter = useCallback(
    () => settleCarouselTo(restingXFor(activeViewRef.current), 260),
    [restingXFor, settleCarouselTo],
  );

  const springDragBack = settleDragToCenter;

  // sw216: when any modal/sheet closes (event/todo editors,
  // quick-add, new category via creatorSheetOpen; Settings via
  // settingsOpen; the Timer alarm editor via its close event),
  // clear any drag flags and spring the pager cleanly back to
  // the exact active page rest (-activeIndex * pageWidth), so
  // swiping after dismissing a sheet can never strand the row
  // mid-transition. At rest this is a no-op snap (no lock), so
  // an immediate swipe still works.
  const resetPagerToActivePage = useCallback(() => {
    carouselDragActiveRef.current = false;
    dragSwitchedRef.current = false;
    settleCarouselTo(restingXFor(activeViewRef.current));
  }, [restingXFor, settleCarouselTo]);

  useEffect(() => {
    if (!creatorSheetOpen && !settingsOpen) resetPagerToActivePage();
  }, [creatorSheetOpen, settingsOpen, resetPagerToActivePage]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(ALARM_EDITOR_CLOSED_EVENT, resetPagerToActivePage);
    return () => sub.remove();
  }, [resetPagerToActivePage]);

  // sw219: the top pill drags the carousel directly. Grant
  // takes ownership of the row (stops any running settle and
  // releases its lock); move writes dragX = -p * pageWidth
  // live (p = continuous display-order progress, 0..2) so the
  // pages glide under the finger in lockstep with the pill
  // thumb; release commits only then - nearest page to the
  // velocity-projected progress - springing pill + pages to
  // that rest via the normal switch/settle path. No page
  // switch or lock happens mid-drag.
  const handlePillDragStart = useCallback(() => {
    stopDragSmoothing();
    dragX.stopAnimation();
    const currentX = dragX.__getValue
      ? dragX.__getValue()
      : dragCurrentRef.current;
    dragCurrentRef.current = currentX;
    dragTargetRef.current = currentX;
    carouselDragActiveRef.current = true;
    dragSwitchedRef.current = false;
    if (swishingTimeoutRef.current) {
      clearTimeout(swishingTimeoutRef.current);
      swishingTimeoutRef.current = null;
    }
    swishingRef.current = false;
    setSwishing(false);
  }, [dragX, stopDragSmoothing]);

  const handlePillDragProgress = useCallback(
    (p) => {
      const w = Math.round(pageWidthRef.current);
      if (!w) return;
      const clamped = Math.max(0, Math.min(2, p));
      const x = -clamped * w;
      carouselDragActiveRef.current = true;
      dragX.setValue(x);
      dragCurrentRef.current = x;
      dragTargetRef.current = x;
    },
    [dragX],
  );

  const handlePillDragRelease = useCallback(
    (p, vx = 0) => {
      carouselDragActiveRef.current = false;
      const order = pageOrder();
      const w = Math.round(pageWidthRef.current) || 1;
      // Flick-aware settle: project the release progress by
      // 140ms of finger velocity (same factor as body-drag
      // finish), then take the nearest page, clamped 0..2.
      const projected = p + (((vx || 0) * 140) / w);
      const targetIndex = Math.max(
        0,
        Math.min(order.length - 1, Math.round(projected)),
      );
      const target = order[targetIndex];
      if (target === activeViewRef.current) {
        settleDragToCenter();
        return;
      }
      dragSwitchedRef.current = true;
      stopDragSmoothing();
      switchViewRef.current(target);
    },
    [settleDragToCenter, stopDragSmoothing],
  );

  const finishPageDrag = useCallback(
    (dx, dy, vx = 0) => {
      const current = activeViewRef.current;
      // Calendar-box gestures never switch views (sw125): a
      // touch that started inside the calendar container pages
      // the month (month responder / touch-end owns it), however
      // hard the scroll - settle back here.
      if (monthGestureRef.current) {
        settleDragToCenter();
        return;
      }
      let target = current;
      const horizontal = Math.abs(dx) > Math.abs(dy) * 1.5;
      if (horizontal) {
        // Pill-style settle (sw118): project the release point
        // by fling velocity and pull to the NEAREST page rest -
        // the same nearest-segment rule as dragging the top
        // Schedule/Tasks/Timer pill, animated the same way.
        const projectedX = restingXFor(current) + dx + (vx || 0) * 140;
        let best = null;
        for (const view of pageOrder()) {
          const rest = restingXFor(view);
          if (best === null || Math.abs(rest - projectedX) < Math.abs(best.rest - projectedX)) {
            best = { view, rest };
          }
        }
        if (best) target = best.view;
      }
      if (target !== current) {
        stopDragSmoothing();
        // Tag BEFORE switching: the root touch-end handler runs
        // right after this release and must stand down, or it
        // pages a second time from the same dx (e.g. Timer ->
        // Tasks overshooting on to Schedule).
        dragSwitchedRef.current = true;
        // sw215: if a pill-tap swish is still running, switchView
        // ignores this switch - and with the finger-follow value
        // left mid-slide and no settle running, the row froze
        // halfway between pages (quick enter-Timer + swipe-out).
        // Settle back to the current page instead so the row
        // always lands on a rest.
        if (swishingRef.current) {
          settleDragToCenter();
        } else {
          switchViewRef.current(target); // swishes to the new page
        }
      } else {
        settleDragToCenter();
      }
    },
    [settleDragToCenter, stopDragSmoothing],
  );

  // Switch immediately when a held drag crosses the threshold, then stop
  // holding the slider: further movement is ignored until the next press.
  // The view-change effect above then swishes the row to the new page
  // (input locked during the slide).
  const switchViaDrag = useCallback(
    (target) => {
      if (monthGestureRef.current) return false;
      if (target === activeViewRef.current) return false;
      dragSwitchedRef.current = true;
      stopDragSmoothing();
      switchViewRef.current(target);
      return true;
    },
    [stopDragSmoothing],
  );

  /* View changes swish the row to the new resting offset (screen
     locked during the slide, see settleCarouselTo). The startup
     preference path syncs prevViewRef itself, so first load still
     lands directly on its page with no slide. */
  useEffect(() => {
    if (prevViewRef.current === activeView) return;
    prevViewRef.current = activeView;
    settleCarouselTo(restingXFor(activeView));
  }, [activeView, restingXFor, settleCarouselTo]);

  /* Keep the resting offset correct after a resize/rotation. */
  useEffect(() => {
    if (dragRafRef.current != null || dragSwitchedRef.current) return;
    const rest = restingXFor(activeViewRef.current);
    dragX.stopAnimation();
    dragX.setValue(rest);
    dragCurrentRef.current = rest;
    dragTargetRef.current = rest;
    // A snap mid-swish (resize) ends the slide: release the lock.
    if (swishingTimeoutRef.current) {
      clearTimeout(swishingTimeoutRef.current);
      swishingTimeoutRef.current = null;
    }
    swishingRef.current = false;
    setSwishing(false);
  }, [pageInnerWidth, dragX, restingXFor]);

  /* When the starting-screen choice flips the page order (in Main
     Settings), the row MUST snap to the (new) resting offset
     immediately: this effect is authoritative on a flip - it stops
     any in-flight swish/smoothing, clears the swish lock, then sets
     the offset outright. Bailing out while a swish runs (the old
     guard) raced the view-change settle and could strand the row
     at an offset displaying neither page (blank pages on iOS after
     Apply). activeViewRef is already synced by its effect above
     (declared earlier), so this reads the chosen page. */
  useEffect(() => {
    stopDragSmoothing();
    dragX.stopAnimation();
    if (swishingTimeoutRef.current) {
      clearTimeout(swishingTimeoutRef.current);
      swishingTimeoutRef.current = null;
    }
    swishingRef.current = false;
    setSwishing(false);
    const rest = restingXFor(activeViewRef.current);
    dragX.setValue(rest);
    dragCurrentRef.current = rest;
    dragTargetRef.current = rest;
  }, [scheduleFirst, dragX, restingXFor, stopDragSmoothing]);

  const swipePanResponder = useMemo(
    () =>
      PanResponder.create({
        // Claim the gesture as soon as the hold-and-drag goes sideways, so
        // click-holding anywhere on the page and sliding works, while
        // vertical scrolling keeps working as normal.
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          !isPageDragLocked() &&
          !swishingRef.current &&
          !monthGestureRef.current &&
          Math.abs(gestureState.dx) > 14 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy) * 1.5,
        onPanResponderGrant: () => {
          carouselDragActiveRef.current = true;
          setSwipeActive(true);
          dragSwitchedRef.current = false;
          stopDragSmoothing();
          dragX.stopAnimation();
          const rest = restingXFor(activeViewRef.current);
          dragX.setValue(rest);
          dragTargetRef.current = rest;
          dragCurrentRef.current = rest;
        },
        onPanResponderMove: (_event, gestureState) => {
          if (isPageDragLocked()) return;
          // Seamless live follow: the page row tracks the finger
          // 1:1, clamped to the first/last resting offsets, and
          // the release handler settles it to the neighbouring
          // page or back to centre - no threshold flip mid-drag.
          const rest = restingXFor(activeViewRef.current);
          const minX = -(pageOrder().length - 1) * Math.round(pageWidthRef.current);
          const next = Math.max(minX, Math.min(0, rest + gestureState.dx));
          dragX.setValue(next);
          dragCurrentRef.current = next;
          dragTargetRef.current = next;
        },
        onPanResponderRelease: (_event, gestureState) => {
          carouselDragActiveRef.current = false;
          setSwipeActive(false);
          if (dragSwitchedRef.current) {
            return; // settle animation from the switch is already running
          }
          finishPageDrag(gestureState.dx, gestureState.dy, gestureState.vx);
          // Tag the gesture handled: the root touch-end handler
          // runs right after this and must not page a second time
          // from the same dx (double-skip race). Cleared at the
          // next touch start / PanResponder grant.
          dragSwitchedRef.current = true;
        },
        onPanResponderTerminate: () => {
          carouselDragActiveRef.current = false;
          setSwipeActive(false);
          dragSwitchedRef.current = false;
          springDragBack();
        },
      }),
    [dragX, finishPageDrag, restingXFor, springDragBack, stopDragSmoothing, switchViaDrag],
  );

  // Physical-touch month swipe inside the schedule container
  // (week card): touches starting inside are tagged immediately
  // (markMonthGesture / the label), so the page swipe declines
  // them and this responder pages the month on the first sideways
  // move - no dwell (left -> next month, right -> previous; the
  // release handler in handleViewTouchEnd sees monthPagedRef and
  // does not page a second time). Native only - web uses
  // mouse/wheel paths.
  const monthSwipePanResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, gestureState) =>
          Platform.OS !== 'web' &&
          activeViewRef.current === 'schedule' &&
          !monthSwishRef.current &&
          !monthPagedRef.current &&
          Math.abs(gestureState.dx) > 12 &&
          Math.abs(gestureState.dx) > Math.abs(gestureState.dy),
        onPanResponderGrant: () => {
          setSwipeActive(true);
          monthGestureRef.current = true;
        },
        onPanResponderRelease: () => {
          setSwipeActive(false);
        },
        onPanResponderTerminate: () => {
          setSwipeActive(false);
        },
        onPanResponderMove: (_event, gestureState) => {
          if (monthPagedRef.current || monthSwishRef.current) return;
          if (
            Math.abs(gestureState.dx) <= 28 ||
            Math.abs(gestureState.dx) <= Math.abs(gestureState.dy)
          ) {
            return;
          }
          // Tagged gesture (it STARTED inside the container):
          // page the month now - left -> next month, right ->
          // previous - or, if it started on the month/year
          // label, step the selected day instead (left -> next
          // date). Decided by the start tag alone; measured
          // container rects can be stale right after a page flip
          // and must not send an inside swipe to Tasks.
          // (monthPagedRef suppresses the release handler's
          // month page, so it turns exactly once.)
          monthPagedRef.current = true;
          if (labelGestureRef.current) {
            stepSelectedDayRef.current?.(gestureState.dx < 0 ? 1 : -1);
          } else {
            goCalendarMonthRef.current?.(gestureState.dx < 0 ? 1 : -1);
          }
        },
      }),
    [],
  );

  /* Mouse (web): press-hold-drag with the cursor anywhere on the page. */
  const mouseDragRef = useRef(null);
  const handlePageMouseDown = useCallback(
    (event) => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      if (isPageDragLocked()) return;
      if (swishingRef.current) return;
      const nativeEvent = event?.nativeEvent || event;
      const startX = nativeEvent?.clientX;
      const startY = nativeEvent?.clientY;
      if (startX == null || startY == null) return;
      // Calendar-box presses page the month (sw124, parity with
      // native capture): the label rect day-steps, the rest of
      // the card rect pages months. The "show all" line sits
      // BELOW the card, outside this rect, so swipes starting
      // there still switch pages.
      if (activeViewRef.current === 'schedule') {
        if (pointInRect(monthNavRectRef.current, startX, startY)) {
          monthGestureRef.current = true;
          labelGestureRef.current = true;
        } else if (pointInRect(weekCardRectRef.current, startX, startY)) {
          monthGestureRef.current = true;
          labelGestureRef.current = false;
        }
      }
      // Refresh the cached rects for the next gesture either way.
      measureMonthNav();

      carouselDragActiveRef.current = true;
      mouseDragRef.current = { startX, startY, claimed: false };
      dragSwitchedRef.current = false;
      stopDragSmoothing();
      dragX.stopAnimation();
      const restX = restingXFor(activeViewRef.current);
      dragX.setValue(restX);
      dragCurrentRef.current = restX;
      dragTargetRef.current = restX;

      const cleanup = () => {
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        window.removeEventListener('blur', onBlur);
      };

      const onMouseMove = (moveEvent) => {
        const drag = mouseDragRef.current;
        if (!drag) {
          cleanup();
          return;
        }
        // Released outside the window: stop holding immediately.
        if (moveEvent.buttons === 0) {
          carouselDragActiveRef.current = false;
          mouseDragRef.current = null;
          cleanup();
          if (drag.claimed && !dragSwitchedRef.current) springDragBack();
          dragSwitchedRef.current = false;
          return;
        }
        if (dragSwitchedRef.current) return;
        // A row drag (hamburger held) locks the page swipe entirely.
        if (isPageDragLocked()) {
          drag.claimed = false;
          return;
        }
        // Month dragging (press started inside the container):
        // pages the month by direction (left -> next, right ->
        // previous), decided by where the press started.
        // Presses starting outside fall through to the page drag
        // below and flip pages at once.
        if (monthGestureRef.current) {
          if (monthSwishRef.current) return;
          const mdx = moveEvent.clientX - drag.startX;
          const mdy = moveEvent.clientY - drag.startY;
          if (Math.abs(mdx) > 28 && Math.abs(mdx) > Math.abs(mdy)) {
            setSwipeActive(true);
            monthGestureRef.current = false;
            if (labelGestureRef.current) {
              labelGestureRef.current = false;
              stepSelectedDayRef.current?.(mdx < 0 ? 1 : -1);
            } else {
              goCalendarMonthRef.current?.(mdx < 0 ? 1 : -1);
            }
            carouselDragActiveRef.current = false;
            mouseDragRef.current = null;
            cleanup();
          }
          return;
        }

        const dx = moveEvent.clientX - drag.startX;
        const dy = moveEvent.clientY - drag.startY;
        if (
          !drag.claimed &&
          Math.abs(dx) > 14 &&
          Math.abs(dx) > Math.abs(dy) * 1.5
        ) {
          drag.claimed = true;
          setSwipeActive(true);
        }
        if (!drag.claimed) return;

        // Follow the cursor 1:1 like a finger drag (sw120);
        // release settles via finishPageDrag (nearest page).
        const restX = restingXFor(activeViewRef.current);
        const minX = -(pageOrder().length - 1) * Math.round(pageWidthRef.current);
        dragX.setValue(Math.max(minX, Math.min(0, restX + dx)));
      };

      const onMouseUp = (upEvent) => {
        carouselDragActiveRef.current = false;
        setSwipeActive(false);
        const drag = mouseDragRef.current;
        const wasMonthGesture = Boolean(drag) && monthGestureRef.current;
        const wasLabelGesture = Boolean(drag) && labelGestureRef.current;
        mouseDragRef.current = null;
        cleanup();
        monthGestureRef.current = false;
        labelGestureRef.current = false;
        monthZoneStampRef.current = null;
        monthPagedRef.current = false;
        // Released before the move threshold paged: the press
        // started inside, so it pays out the month page by
        // direction (left -> next, right -> previous).
        if (
          wasMonthGesture &&
          !dragSwitchedRef.current &&
          !monthSwishRef.current
        ) {
          const mdx = upEvent.clientX - drag.startX;
          const mdy = upEvent.clientY - drag.startY;
          if (Math.abs(mdx) > 28 && Math.abs(mdx) > Math.abs(mdy)) {
            if (wasLabelGesture) {
              stepSelectedDayRef.current?.(mdx < 0 ? 1 : -1);
            } else {
              goCalendarMonthRef.current?.(mdx < 0 ? 1 : -1);
            }
          }
          return;
        }
        if (dragSwitchedRef.current) {
          dragSwitchedRef.current = false;
          return; // settle animation from the switch is already running
        }
        if (!drag || !drag.claimed) return;
        finishPageDrag(
          upEvent.clientX - drag.startX,
          upEvent.clientY - drag.startY,
          0,
        );
      };

      const onBlur = () => {
        carouselDragActiveRef.current = false;
        setSwipeActive(false);
        const drag = mouseDragRef.current;
        mouseDragRef.current = null;
        cleanup();
        monthGestureRef.current = false;
        monthZoneStampRef.current = null;
        monthPagedRef.current = false;
        if (drag?.claimed && !dragSwitchedRef.current) springDragBack();
        dragSwitchedRef.current = false;
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
      window.addEventListener('blur', onBlur);
    },
    [dragX, finishPageDrag, restingXFor, springDragBack, stopDragSmoothing, switchViaDrag],
  );

  /* ---------------- week navigation ---------------- */

  const goWeek = useCallback((delta) => {
    setSelectionBubbleOn(false);
    setWeekStart((prev) => addDays(prev, delta * 7));
    setSelectedISO((prev) => toISODate(addDays(fromISODate(prev), delta * 7)));
  }, []);

  // Slide/fade the week card whenever the displayed week changes.
  useEffect(() => {
    const previous = prevWeekStartRef.current;
    prevWeekStartRef.current = weekStart;
    if (previous.getTime() === weekStart.getTime()) return;
    const direction = weekStart.getTime() > previous.getTime() ? 1 : -1;
    weekSlide.setValue(direction * 28);
    Animated.timing(weekSlide, {
      toValue: 0,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [weekStart, weekSlide]);

  const selectDay = useCallback((iso) => {
    setSelectionBubbleOn(true);
    setSelectedISO(iso);
    setWeekStart(startOfWeek(fromISODate(iso)));
  }, []);

  // While the calendar is expanded the header arrows step months;
  // collapsed they step weeks (goWeek).
  // Month paging (sw216, supersedes sw164/sw165/sw167): the
  // 7-day strip follows two landing rules - paging into the
  // CURRENT month lands on today (the week containing today,
  // adjacent-month fill days included), and paging to any
  // other month lands on its 1st (the first week row of that
  // month, leading previous-month days included). The old
  // same-day landing, spill-week step-back and reversible
  // restore pair are gone; chevron, label-swipe and label-wheel
  // month paging all funnel through here. (todayISO() is called
  // inside the callback: the render-scope `today` const is
  // declared further down and must not be read here.)
  const goCalendarMonth = useCallback(
    (delta) => {
      setSelectionBubbleOn(false);
      const target = addMonths(fromISODate(selectedISO), delta);
      const todayDate = fromISODate(todayISO());
      const isCurrentMonth =
        target.getFullYear() === todayDate.getFullYear() &&
        target.getMonth() === todayDate.getMonth();
      const next = isCurrentMonth
        ? todayDate
        : new Date(target.getFullYear(), target.getMonth(), 1);
      setSelectedISO(toISODate(next));
      setWeekStart(startOfWeek(next));
    },
    [selectedISO],
  );
  // Month-label swipe handlers are registered earlier in the file;
  // they reach the latest goCalendarMonth through this ref.
  const goCalendarMonthRef = useRef(goCalendarMonth);
  goCalendarMonthRef.current = goCalendarMonth;

  // Label swipe = step the selected day by one (week strip and
  // month label follow; crossing a month boundary rolls over).
  const stepSelectedDay = useCallback(
    (delta) => {
      setSelectionBubbleOn(false);
      const next = addDays(fromISODate(selectedISO), delta);
      setSelectedISO(toISODate(next));
      setWeekStart(startOfWeek(next));
    },
    [selectedISO],
  );
  const stepSelectedDayRef = useRef(stepSelectedDay);
  stepSelectedDayRef.current = stepSelectedDay;

  // Web: scrolling (wheel/trackpad) while over the month/year label
  // pages months; the label then swishes like the page switch.
  const handleMonthWheel = useCallback((event) => {
    if (activeViewRef.current !== 'schedule' || monthSwishRef.current) return;
    const native = event?.nativeEvent || {};
    const delta = (native.deltaX || 0) + (native.deltaY || 0);
    if (!delta) return;
    if (
      monthWheelAccRef.current !== 0 &&
      Math.sign(monthWheelAccRef.current) !== Math.sign(delta)
    ) {
      monthWheelAccRef.current = delta;
      return;
    }
    monthWheelAccRef.current += delta;
    if (Math.abs(monthWheelAccRef.current) > 24) {
      const dir = monthWheelAccRef.current > 0 ? 1 : -1;
      monthWheelAccRef.current = 0;
      goCalendarMonthRef.current?.(dir);
    }
  }, []);

  /* ---------------- event editor ---------------- */

  const openCreateEvent = useCallback(() => {
    setEditingEvent(null);
    setEventEditorOpen(true);
    closeMenu();
  }, []);

  const openEditEvent = useCallback((event) => {
    setEditingEvent(event);
    setEventEditorOpen(true);
  }, []);

  const closeEventEditor = useCallback(() => {
    setEventEditorOpen(false);
    setEditingEvent(null);
  }, []);

  // sw193: pencil on an event card opens the quick time/colour
  // sheet. Saving patches start/end/colour via the same update
  // path as the full editor (the sheet sends the whole row, since
  // the repository sanitizes complete payloads); returns false on
  // failure so the sheet stays open with the user's changes.
  const openQuickEditEvent = useCallback((event) => {
    setQuickEditEvent(event);
  }, []);

  const closeQuickEditEvent = useCallback(() => {
    setQuickEditEvent(null);
  }, []);

  const handleQuickEditSave = useCallback(
    async (payload) => {
      try {
        await editEvent(payload);
        showToast('Event updated');
        return true;
      } catch (error) {
        showToast(describeError(error));
        return false;
      }
    },
    [editEvent, showToast],
  );

  /* ---------------- deep links ---------------- */

  // Widget taps arrive as ischedule://event/<id> — stash the id and
  // open that event's editor as soon as the event list contains it
  // (handles cold starts where the list is still loading).
  useEffect(() => {
    let cancelled = false;
    const handleUrl = (url) => {
      if (!url) return;
      const match = /\/event\/([^/?#]+)/.exec(url);
      if (match) {
        try {
          pendingEventIdRef.current = decodeURIComponent(match[1]);
        } catch {
          pendingEventIdRef.current = match[1];
        }
      }
    };
    Linking.getInitialURL()
      .then((url) => {
        if (!cancelled) handleUrl(url);
      })
      .catch(() => {});
    const subscription = Linking.addEventListener('url', ({ url }) => handleUrl(url));
    return () => {
      cancelled = true;
      if (subscription && typeof subscription.remove === 'function') {
        subscription.remove();
      }
    };
  }, []);

  useEffect(() => {
    const pendingId = pendingEventIdRef.current;
    if (!pendingId || !events || events.length === 0) return;
    pendingEventIdRef.current = null;
    const target = events.find((event) => String(event.id) === String(pendingId));
    if (target) {
      setActiveView('schedule');
      openEditEvent(target);
    }
  }, [events, openEditEvent]);

  const handleSaveEvent = useCallback(
    async (payload) => {
      try {
        if (payload.id) {
          await editEvent(payload);
          showToast('Event updated');
        } else {
          await addEvent(payload);
          showToast('Event added');
        }
        // sw181: Schedule alarm on -> also add the Timer alarm
        // + exact-date notification (multi-date saves call this
        // once per saved date, matching the events created).
        if (payload.scheduleAlarmOn) {
          try {
            await addScheduleAlarmForEvent(payload);
          } catch (e) {
            // Event already saved; alarm creation is best-effort.
          }
        }
        if (payload.date) {
          setSelectedISO(payload.date);
          setWeekStart(startOfWeek(fromISODate(payload.date)));
        }
        closeEventEditor();
      } catch (error) {
        showToast(describeError(error));
      }
    },
    [addEvent, editEvent, closeEventEditor, showToast],
  );

  const handleDeleteEvent = useCallback(
    async (event) => {
      const confirmed = await confirmDelete({
        title: 'Delete event?',
        message: event?.title || 'This event will be removed.',
        confirmLabel: 'Delete',
      });
      if (!confirmed) return;
      try {
        await removeEventGroup(event);
        await removeScheduleAlarmsForEvent(event);
        closeEventEditor();
        showToast('Event deleted');
      } catch (error) {
        showToast(describeError(error));
      }
    },
    [removeEventGroup, closeEventEditor, showToast, confirmDelete],
  );

  /* ---------------- todo actions ---------------- */

  const todoCategories = useMemo(() => {
    const map = new Map();
    for (const todo of todos) {
      const key = categoryKey(todo.category);
      if (!map.has(key)) {
        map.set(key, { key, category: todo.category, colorKey: todo.color });
      }
    }
    for (const item of savedCategories) {
      if (!map.has(item.key)) {
        map.set(item.key, { key: item.key, category: item.category, colorKey: item.colorKey });
      }
    }
    return [...map.values()];
  }, [todos, savedCategories]);

  const openCreateTodo = useCallback((preset) => {
    if (typeof preset === 'string') {
      setTodoPreset({ category: preset, colorKey: undefined });
    } else if (preset && preset.category) {
      setTodoPreset({
        category: preset.category,
        colorKey: preset.colorKey || preset.color,
      });
    } else {
      setTodoPreset({ category: '', colorKey: undefined });
    }
    setTodoEditorOpen(true);
    closeMenu();
  }, []);

  // Note: neither tapping an item's pencil in edit mode nor a
  // category card's + button opens TodoEditor any more - TodoCard
  // shows its simple name-only panels for both (handleRenameTodo /
  // handleAddTodoToCategory above). The full editor now opens only
  // from the blank-state box's + (no category exists yet there),
  // so editingTodo stays null.

  // "Add items to the top" placement: todos are kept sorted by
  // creation time, so the manual per-category order is what puts a
  // fresh item first - prepend its id there (the unchecked-first
  // partition in groupTodos then keeps it at the very top).
  const prependToTodoOrder = useCallback((categoryKeyValue, todoId) => {
    const id = String(todoId);
    setTodoOrder((prev) => ({
      ...prev,
      [categoryKeyValue]: [
        id,
        ...(prev[categoryKeyValue] || []).filter((savedId) => String(savedId) !== id),
      ],
    }));
  }, []);
  const addTodoWithPlacement = useCallback(
    async (input) => {
      const created = await addTodo(input);
      if (created && appSettingsRef.current.addItemsToTop !== false) {
        prependToTodoOrder(categoryKey(created.category), created.id);
      }
      return created;
    },
    [addTodo, prependToTodoOrder],
  );

  const closeTodoEditor = useCallback(() => {
    setTodoEditorOpen(false);
    setEditingTodo(null);
  }, []);

  const handleSaveTodo = useCallback(
    async (payload) => {
      try {
        const existing = todoCategories.find(
          (item) => item.key === categoryKey(payload.category),
        );
        const payloadWithColor = {
          ...payload,
          color: existing ? existing.colorKey : payload.color,
        };
        if (editingTodo) {
          await editTodo(editingTodo, payloadWithColor);
          setTodoEditorOpen(false);
          setEditingTodo(null);
          showToast('Assignment updated');
        } else {
          await addTodoWithPlacement(payloadWithColor);
          setTodoEditorOpen(false);
          setAssignmentAddedNonce((n) => n + 1);
        }
      } catch (error) {
        setTodoEditorOpen(false);
        setEditingTodo(null);
        showToast(describeTodoError(error));
      }
    },
    [addTodoWithPlacement, editTodo, editingTodo, todoCategories, showToast],
  );

  // Restore Data save: the pasted text's categories become real
  // assignments, category by category, in order.

  const handleSaveRestoreData = useCallback(
    async (categories) => {
      let count = 0;
      const createdCategories = new Map();
      try {
        for (const category of categories || []) {
          for (const rawTitle of category.items || []) {
            const title = String(rawTitle || '').trim();
            if (!title) continue;
            const created = await addTodo({ title, category: category.name, completed: false });
            if (created?.category) {
              const key = categoryKey(created.category);
              if (!createdCategories.has(key)) {
                createdCategories.set(key, {
                  key,
                  category: created.category,
                  colorKey: created.color || DEFAULT_TODO_COLOR,
                });
              }
            }
            count += 1;
          }
        }
      } catch (error) {
        showToast(describeTodoError(error));
        return false;
      }
      if (count === 0) {
        showToast('Nothing to restore — every item was removed.');
        return false;
      }
      try {
        const haptic = Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        );
        if (haptic && typeof haptic.catch === 'function') haptic.catch(() => {});
      } catch (e) {
        // Haptics are best-effort.
      }
      // Persist restored categories as boxes too, so they stay
      // listed in Tasks even after their items are deleted later.
      if (createdCategories.size > 0) {
        setSavedCategories((prev) => {
          const existingKeys = new Set(prev.map((item) => item.key));
          const additions = [...createdCategories.values()].filter(
            (item) => !existingKeys.has(item.key),
          );
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }
      showToast(count === 1 ? 'Restored 1 assignment' : `Restored ${count} assignments`);
      switchView('todos');
      return true;
    },
    [addTodo, showToast, switchView],
  );

  const handleCreateCategory = useCallback(
    (name, colorKey) => {
      const category = String(name || '').replace(/\s+/g, ' ').trim();
      if (!category) return 'Give the category a name first.';
      if (todoCategories.some((item) => item.key === categoryKey(category))) {
        return 'That category already exists.';
      }
      const key = categoryKey(category);
      setSavedCategories((prev) => [
        ...prev,
        { key, category, colorKey: colorKey || DEFAULT_TODO_COLOR },
      ]);
      return true;
    },
    [todoCategories],
  );

  const handleDeleteCategory = useCallback(
    async (group) => {
      const items = todos.filter(
        (t) => categoryKey(t.category) === group.key,
      );
      // sw220: confirmation only when the category actually
      // contains assignments; an empty category goes at once.
      let confirmed = true;
      if (items.length > 0) {
        confirmed = await confirmDelete({
          title: 'Delete category?',
          confirmLabel: 'Delete',
        });
      }
      if (!confirmed) return;
      for (const item of items) {
        try {
          await removeTodo(item.id);
        } catch (error) {
          // Keep going: one failed delete must not block the rest.
        }
      }
      setSavedCategories((prev) => prev.filter((item) => item.key !== group.key));
      setScopedDeleteKey(null);
      setScopedEditKey(null);
      setDeleteMode(false);
      setEditMode(false);
      showToast('Category deleted');
    },
    [confirmDelete, showToast, todos, removeTodo],
  );

  // Rename a category from edit mode (pencil beside its name): every
  // assignment in it adopts the new name, and the saved-category entry
  // (key derived from the name), the saved row order, and any scoped
  // edit/delete key follow it. Returns true on success, or an error
  // string for the rename panel to show. The same panel is also the
  // only place a category's colour is changed: when a colourKey is
  // passed and differs, every assignment adopts it too.
  const handleRenameCategory = useCallback(
    async (group, rawName, colorKey) => {
      const category = String(rawName || '').replace(/\s+/g, ' ').trim();
      if (!category) return 'Give the category a name first.';
      if (!group?.key) return 'Category not found.';
      const oldKey = group.key;
      const newKey = categoryKey(category);
      if (
        newKey !== oldKey &&
        savedCategories.some((item) => item.key === newKey)
      ) {
        return 'That category already exists.';
      }
      const nameChanged = !(newKey === oldKey && category === group.category);
      const colorChanged = Boolean(colorKey) && colorKey !== group.colorKey;
      if (!nameChanged && !colorChanged) return true;
      try {
        for (const todo of group.items || []) {
          await editTodo(todo, {
            ...todo,
            category,
            ...(colorChanged ? { color: colorKey } : null),
          });
        }
      } catch (error) {
        showToast(describeTodoError(error));
        return 'Could not update the category.';
      }
      setSavedCategories((prev) => {
        if (prev.some((item) => item.key === oldKey)) {
          return prev.map((item) =>
            item.key === oldKey
              ? {
                  ...item,
                  key: newKey,
                  category,
                  ...(colorChanged ? { colorKey } : null),
                }
              : item,
          );
        }
        return [
          ...prev,
          {
            key: newKey,
            category,
            colorKey: colorChanged
              ? colorKey
              : group.colorKey || DEFAULT_TODO_COLOR,
          },
        ];
      });
      setTodoOrder((prev) => {
        if (!(oldKey in prev)) return prev;
        const { [oldKey]: order, ...rest } = prev;
        return { ...rest, [newKey]: order };
      });
      setScopedEditKey((prev) => (prev === oldKey ? newKey : prev));
      setScopedDeleteKey((prev) => (prev === oldKey ? newKey : prev));
      showToast(nameChanged ? 'Category renamed' : 'Category colour updated');
      return true;
    },
    [editTodo, savedCategories, showToast],
  );

  // Rename a single assignment from edit mode (pencil circle on the
  // item): the simple name-only panel, mirroring the category rename
  // panel. Only the title changes - category, colour, and done state
  // are kept as they are. Returns true on success, or an error string
  // for the panel to show.
  const handleRenameTodo = useCallback(
    async (todo, rawTitle) => {
      const title = String(rawTitle || '').replace(/\s+/g, ' ').trim();
      if (!title) return 'Give the assignment a name first.';
      if (!todo) return 'Assignment not found.';
      if (title === todo.title) return true;
      try {
        await editTodo(todo, { ...todo, title });
      } catch (error) {
        showToast(describeTodoError(error));
        return 'Could not rename the assignment.';
      }
      showToast('Assignment renamed');
      return true;
    },
    [editTodo, showToast],
  );

  // Add an assignment from a category card's + button: the simple
  // name-only panel (same UI as the item pencil rename). The new
  // assignment lands in that card's category with its colour, and
  // the green "Assignment added" pill confirms it. Returns true on
  // success, or an error string for the panel to show.
  const handleAddTodoToCategory = useCallback(
    async (group, rawTitle) => {
      const title = String(rawTitle || '').replace(/\s+/g, ' ').trim();
      if (!title) return 'Give the assignment a name first.';
      if (!group?.category) return 'Category not found.';
      try {
        await addTodoWithPlacement({
          title,
          category: group.category,
          color: group.colorKey || DEFAULT_TODO_COLOR,
          completed: false,
        });
      } catch (error) {
        showToast(describeTodoError(error));
        return 'Could not add the assignment.';
      }
      setAssignmentAddedNonce((n) => n + 1);
      return true;
    },
    [addTodoWithPlacement, showToast],
  );

  /* ---------------- shared-in from other apps (iOS share extension) ---------------- */

  // The share extension confirms shared text/URLs in its own sheet,
  // then opens this app at ischedule://share?text=... (see
  // src/components/ShareExtension.js). Each non-empty line becomes
  // an assignment in the To-do category (bullet/number markers from
  // the source app are stripped), then we land on Tasks. The
  // extension's native query parsing percent-encodes once more on
  // the way out, so the text is decoded again here (best-effort).
  const lastSharedRef = useRef({ url: '', at: 0 });
  const importSharedText = useCallback(
    async (rawText) => {
      let text = String(rawText || '');
      try {
        text = decodeURIComponent(text);
      } catch (e) {
        // Already-decoded text with a stray "%" — use as-is.
      }
      const lines = text
        .split(/\r\n|\r|\n/)
        .map((line) =>
          line
            .replace(/^\s*(?:[-*•·▪○◦►>]\s+|\d+[.)]\s+)/, '')
            .replace(/\s+/g, ' ')
            .trim(),
        )
        .filter(Boolean)
        .slice(0, 50)
        .map((line) => line.slice(0, 120));
      if (lines.length === 0) return;
      const target =
        todoCategories.find(
          (item) => categoryKey(item.category) === categoryKey('To-do'),
        ) ||
        todoCategories[0] || { category: 'To-do', colorKey: DEFAULT_TODO_COLOR };
      activateTodos();
      let added = 0;
      for (const title of lines) {
        try {
          await addTodo({
            title,
            category: target.category,
            color: target.colorKey || DEFAULT_TODO_COLOR,
            completed: false,
          });
          added += 1;
        } catch (error) {
          // Keep importing the remaining lines.
        }
      }
      if (added > 0) {
        switchView('todos');
        setAssignmentAddedNonce((n) => n + 1);
        showToast(
          added === 1 ? 'Assignment added' : `Added ${added} assignments`,
        );
      }
    },
    [addTodo, todoCategories, activateTodos, switchView, showToast],
  );
  const importSharedTextRef = useRef(importSharedText);
  importSharedTextRef.current = importSharedText;

  // Shared photo from another app's share sheet: the file lives in
  // the app-group sharedData container. Open the same Restore
  // review sheet used for in-app photo picks so the user can check
  // the extracted categories/items before they land in Tasks. The
  // temp file is deleted when the sheet closes (onClose below).
  const importSharedImage = useCallback(async (rawPath) => {
    // Shared photos are no longer read back in — Restore Data now
    // takes pasted list text. Register the temp file so it still
    // gets cleaned up, then point at the text box.
    let value = String(rawPath || '');
    try {
      value = decodeURIComponent(value);
    } catch (e) {
      // Already-decoded path with a stray "%" — use as-is.
    }
    value = value.trim();
    if (!value) return;
    const uri =
      value.startsWith('file://') || value.startsWith('content://')
        ? value
        : value.startsWith('/')
          ? `file://${value}`
          : value;
    pendingSharedImageUriRef.current = uri;
    await clearPendingSharedImage();
    showToast('Photos can no longer be restored — open Restore Data and paste your list text.');
  }, [clearPendingSharedImage, showToast]);
  const importSharedImageRef = useRef(importSharedImage);
  importSharedImageRef.current = importSharedImage;

  useEffect(() => {
    let cancelled = false;
    const handleUrl = async ({ url }) => {
      if (!url) return;
      const now = Date.now();
      if (
        url === lastSharedRef.current.url &&
        now - lastSharedRef.current.at < 10000
      ) {
        return; // cold-start + listener double delivery of one share
      }
      lastSharedRef.current = { url, at: now };
      try {
        const parsed = Linking.parse(url);
        const params = parsed.queryParams || {};
        const rawImage = params.image || params.sharedImage || '';
        if (rawImage) {
          await importSharedImageRef.current(String(rawImage));
          return;
        }
        const raw = params.text || params.url || params.sharedText || '';
        if (raw) await importSharedTextRef.current(String(raw));
      } catch (e) {
        // Not a share link (or malformed) — ignore.
      }
    };
    Linking.getInitialURL()
      .then((url) => {
        if (!cancelled && url) handleUrl({ url });
      })
      .catch(() => {});
    const subscription = Linking.addEventListener('url', handleUrl);
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  const handleSelectStartView = useCallback((view) => {
    const pref = view === 'todos' ? 'todos' : 'schedule';
    setStartView(pref);
    writeAppSettings({ startView: pref });
    // Land on the chosen page right away: the pages legitimately
    // swap sides (chosen page first/on the left, the other on its
    // right) and the user sees their pick in place as settings
    // closes - not just on the next launch.
    switchViewRef.current?.(pref);
  }, []);

  // Behaviour settings from Main Settings (switches/selectors)
  // commit immediately: state first (the sheet and board behind it
  // re-render live), then persist.
  const handleToggleSetting = useCallback((key, value) => {
    const next = { ...appSettingsRef.current, [key]: value };
    appSettingsRef.current = next;
    setAppSettings(next);
    writeAppSettings(next);
  }, []);

  const handleQuickAddTodo = useCallback(
    async (payload) => {
      try {
        await addTodoWithPlacement(payload);
        return true;
      } catch (error) {
        showToast(describeTodoError(error));
        return false;
      }
    },
    [addTodoWithPlacement, showToast],
  );

  const handleReorderTodos = useCallback((categoryKeyValue, orderedIds) => {
    setTodoOrder((prev) => ({
      ...prev,
      [categoryKeyValue]: orderedIds.map((id) => String(id)),
    }));
  }, []);

  // Row dragged onto a different category container: it adopts that
  // category (and its colour) and slots into the target order at the
  // dropped position; the source order closes the gap. `fromIds` /
  // `toIds` are the full display-order id lists captured by the cards
  // at drop time (visible rows are a prefix of these when collapsed).
  const handleMoveTodoToCategory = useCallback(
    async ({ todo, fromKey, fromIds, toKey, toCategory, toColorKey, toIds, toIndex }) => {
      if (!todo || !toKey || toKey === fromKey) return;
      const todoId = String(todo.id);
      const targetIds = (toIds || []).map(String).filter((id) => id !== todoId);
      const insertAt = Math.max(0, Math.min(targetIds.length, toIndex || 0));
      targetIds.splice(insertAt, 0, todoId);
      setTodoOrder((prev) => ({
        ...prev,
        [fromKey]: (fromIds || []).map(String),
        [toKey]: targetIds,
      }));
      try {
        await editTodo(todo, {
          ...todo,
          category: toCategory || todo.category,
          color: toColorKey || todo.color,
        });
        showToast(`Moved to ${toCategory || 'that category'}`);
      } catch (error) {
        showToast(describeTodoError(error));
      }
    },
    [editTodo, showToast],
  );

  // Assignment dragged onto a Schedule date: it is duplicated onto
  // the calendar as an event on that day (same title/colour, default
  // 9-10am slot like a new event). The assignment itself stays in
  // Tasks - dropping on Schedule copies, it does not move.
  const handleDropTodoOnDate = useCallback(
    async ({ todo, dateISO }) => {
      if (!todo || !dateISO) return;
      try {
        await addEvent({
          title: todo.title,
          date: dateISO,
          start: '9:00',
          end: '10:00',
          color: todo.color,
        });
      } catch (error) {
        showToast(describeError(error));
        return;
      }
      showToast(`Added to ${formatDayHeading(dateISO)}`);
    },
    [addEvent, showToast],
  );

  const handleToggleTodo = useCallback(
    async (todo) => {
      try {
        await toggleTodo(todo);
      } catch (error) {
        showToast(describeTodoError(error));
      }
    },
    [toggleTodo, showToast],
  );

  const handleDeleteTodo = useCallback(
    async (todo) => {
      // sw220: the red X in delete mode deletes immediately -
      // no confirmation step (entering delete mode is the
      // confirmation).
      try {
        await removeTodo(todo.id);
        showToast('Assignment deleted');
      } catch (error) {
        showToast(describeTodoError(error));
      }
    },
    [removeTodo, showToast, confirmDelete],
  );

  const openCreateForActiveView = useCallback(() => {
    // The FAB floats above the search backdrop, so a tap on it while
    // searching counts as a tap outside the search bar: exit search
    // first (a second tap then opens the editor).
    if (searchOpen) {
      toggleSearch();
      return;
    }
    if (activeView === 'todos') {
      closeMenu();
      setQuickAddOpen(true);
    } else {
      openCreateEvent();
    }
  }, [activeView, openCreateEvent, closeMenu, searchOpen, toggleSearch]);

  /* ---------------- sharing ---------------- */

  const shareTextNative = useCallback(
    async (title, text) => {
      try {
        const nav = globalThis.navigator;
        if (nav?.share) {
          await nav.share({ title, text });
          return;
        }
        await Share.share({ title, message: text });
      } catch (error) {
        if (error?.name === 'AbortError') return;
        try {
          const clipboard = globalThis.navigator?.clipboard;
          if (clipboard?.writeText) {
            await clipboard.writeText(text);
            showToast('Copied to clipboard');
          } else {
            showToast('Sharing is unavailable right now');
          }
        } catch (clipboardError) {
          showToast('Sharing is unavailable right now');
        }
      }
    },
    [showToast],
  );

  const handleShare = useCallback(async () => {
    let title = 'Schedule';
    let text = '';

    if (activeView === 'schedule') {
      const hasWeekEvents = Array.from({ length: 7 }, (_, i) =>
        toISODate(addDays(weekStart, i)),
      ).some((iso) => eventsOn(events, iso).length > 0);

      if (!hasWeekEvents) {
        showToast('Nothing scheduled this week');
        return;
      }
      text = buildScheduleShareText(weekStart, events);
    } else {
      if (todos.length === 0) {
        showToast('Nothing to share yet');
        return;
      }
      title = 'Assignments';
      text = buildTodoShareText(todos);
    }

    await shareTextNative(title, text);
  }, [activeView, events, showToast, todos, weekStart, shareTextNative]);

  // sw223: the Backup / Export (share) icon was removed from the
  // menu rail; sharing stays on the top-right share button.

  // Compiled assignments overview (share button): categories in board
  // order with only their open (unchecked) items.
  const overviewGroups = useMemo(() => {
    const grouped = groupTodos(
      todos,
      todoOrder,
      appSettings.showCheckedBelow !== false,
    );
    const byKey = new Map(grouped.map((group) => [group.key, group]));
    const ordered = [];
    for (const saved of savedCategories) {
      const group = byKey.get(saved.key);
      if (group) {
        ordered.push(group);
        byKey.delete(saved.key);
      }
    }
    for (const group of grouped) {
      if (byKey.has(group.key)) {
        ordered.push(group);
        byKey.delete(group.key);
      }
    }
    return ordered
      .map((group) => ({
        ...group,
        items: group.items.filter((todo) => !todo.completed),
      }))
      .filter((group) => group.items.length > 0);
  }, [todos, todoOrder, savedCategories, appSettings.showCheckedBelow]);

  const shareBtnRef = useRef(null);
  const [shareOrigin, setShareOrigin] = useState(null);
  const [overviewOpen, setOverviewOpen] = useState(false);

  const openAssignmentsOverview = useCallback(() => {
    // Assignments may not have loaded yet if Schedule opened first.
    activateTodos();
    shareBtnRef.current?.measureInWindow?.((x, y, w, h) => {
      setShareOrigin({ x, y, width: w, height: h });
    });
    setOverviewOpen(true);
  }, [activateTodos]);
  const overviewPress = useInstantPress(openAssignmentsOverview);

  const handleShareAssignments = useCallback(async () => {
    if (overviewGroups.length === 0) {
      showToast('Nothing to share yet');
      return;
    }
    await shareTextNative(
      'Assignments',
      buildAssignmentsOverviewShareText(overviewGroups),
    );
  }, [overviewGroups, shareTextNative, showToast]);

  /* ---------------- derived values ---------------- */

  const today = todayISO();
  const normalizedSearch = searchQuery.trim().toLowerCase();

  useEffect(() => {
    setShowAllDayEvents(false);
  }, [normalizedSearch, selectedISO]);

  const visibleDayEvents = useMemo(
    () =>
      eventsOn(events, selectedISO).filter((event) => {
        if (!normalizedSearch) return true;
        return `${event.title} ${event.notes || ''}`
          .toLowerCase()
          .includes(normalizedSearch);
      }),
    [events, normalizedSearch, selectedISO],
  );

  const filteredTodos = useMemo(
    () =>
      todos.filter((todo) => {
        if (!normalizedSearch) return true;
        return `${todo.title} ${todo.category}`
          .toLowerCase()
          .includes(normalizedSearch);
      }),
    [normalizedSearch, todos],
  );

  // Global search: events on ANY date, assignments and assignment
  // lists (categories). Ranked starts-with > word-start > contains >
  // fuzzy subsequence, so typing "si" already surfaces similar words
  // live as you type.
  const searchResults = useMemo(() => {
    const q = normalizedSearch;
    if (!q) return [];
    const rankOf = (text) => {
      const t = String(text || '').toLowerCase();
      if (!t) return -1;
      if (t.startsWith(q)) return 0;
      const words = t.split(/[^a-z0-9]+/).filter(Boolean);
      if (words.some((w) => w.startsWith(q))) return 1;
      if (t.includes(q)) return 2;
      let i = 0;
      for (const ch of t) {
        if (ch === q[i]) {
          i += 1;
          if (i === q.length) return 3;
        }
      }
      return -1;
    };
    const bestOf = (a, b) => {
      const x = rankOf(a);
      const y = rankOf(b);
      if (x < 0) return y;
      if (y < 0) return x;
      return Math.min(x, y);
    };
    const out = [];
    for (const ev of events || []) {
      const r = bestOf(ev.title, ev.notes);
      if (r >= 0) {
        out.push({
          key: `e-${ev.id}`,
          kind: 'event',
          rank: r,
          title: ev.title,
          event: ev,
          dateISO: ev.date,
          start: ev.start,
        });
      }
    }
    for (const todo of todos || []) {
      const r = bestOf(todo.title, todo.category);
      if (r >= 0) {
        out.push({
          key: `t-${todo.id}`,
          kind: 'todo',
          rank: r,
          title: todo.title,
          todo,
          category: todo.category,
        });
      }
    }
    for (const cat of todoCategories) {
      const r = rankOf(cat.category);
      if (r >= 0) {
        out.push({
          key: `c-${cat.key}`,
          kind: 'category',
          rank: r,
          title: cat.category,
          category: cat.category,
        });
      }
    }
    const kindOrder = { event: 0, todo: 1, category: 2 };
    out.sort(
      (a, b) =>
        a.rank - b.rank ||
        kindOrder[a.kind] - kindOrder[b.kind] ||
        String(a.title).localeCompare(String(b.title)),
    );
    return out.slice(0, 7);
  }, [normalizedSearch, events, todos, todoCategories]);

  // Tapping a result closes search and takes you straight to it:
  // events open on their date, assignments open their editor, and a
  // list (category) filters the board down to that list.
  const handleSearchResultPress = useCallback(
    (result) => {
      if (!result) return;
      toggleSearch();
      // Just go to the result and flash it white for ~1.5s — no
      // editor opens. The matching card/row/box keyed by this state
      // renders HighlightFlash while it is set.
      const flash = (next) => {
        if (searchHighlightTimer.current) {
          clearTimeout(searchHighlightTimer.current);
        }
        setSearchHighlight(next);
        searchHighlightTimer.current = setTimeout(() => {
          setSearchHighlight(null);
        }, 1500);
      };
      if (result.kind === 'event' && result.event) {
        switchView('schedule');
        if (result.dateISO) {
          setSelectedISO(result.dateISO);
          setWeekStart(startOfWeek(fromISODate(result.dateISO)));
        }
        setShowAllDayEvents(true);
        flash({ kind: 'event', id: result.event.id });
      } else if (result.kind === 'todo' && result.todo) {
        switchView('todos');
        flash({ kind: 'todo', id: result.todo.id });
      } else if (result.kind === 'category') {
        switchView('todos');
        setSearchQuery(result.category || '');
        flash({ kind: 'category', key: categoryKey(result.category || '') });
      }
    },
    [toggleSearch, switchView],
  );

  // Dropdown entrance: quick fade + rise whenever it (re)appears or
  // the query changes, so live results feel animated, not jumpy.
  useEffect(() => {
    if (!searchOpen || !normalizedSearch) return;
    searchDropAnim.setValue(0);
    Animated.timing(searchDropAnim, {
      toValue: 1,
      duration: 190,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [searchOpen, normalizedSearch, searchDropAnim]);

  const activeNotice = activeView === 'todos' ? todoNotice : eventNotice;
  const activeLoading =
    activeView === 'todos' ? todoStatus === 'loading' : eventStatus === 'loading';
  const activeEmpty = activeView === 'todos' ? todos.length === 0 : events.length === 0;

  const contentWidth = Math.min(width, 640);
  const fabInset = Math.max(
    spacing.xl,
    (width - contentWidth) / 2 + spacing.xl,
  );

  const carouselAnimatedStyle = {
    transform: [{ translateX: dragX }],
  };


  // Dark Mode off swaps the page backdrop (and status bar icons)
  // to the light palette; cards/sheets keep their own surfaces.
  const lightTheme = appSettings.darkMode === false;
  const rootBgStyle = lightTheme ? { backgroundColor: paletteLight.bg } : null;

  if (!startupViewLoaded) {
    return <View style={[styles.root, rootBgStyle]} />;
  }

  return (
    <ThemeContext.Provider value={palette}>
    <View style={[styles.root, rootBgStyle]}>
      <StatusBar style={lightTheme ? 'dark' : 'light'} />

      {/* ---------- top bar (fixed OUTSIDE the scroll content:
          it never moves up/down with either page) ---------- */}
      <View
        style={[
          styles.headerWrap,
          { width: contentWidth, paddingTop: insets.top + spacing.md },
        ]}
      >
        <View style={styles.headerRow}>
          <View style={styles.headerSideLeft}>
            <Pressable
              {...guardInstantPress(hamburgerPress)}
              delayPressIn={65}
              accessibilityRole="button"
              accessibilityLabel="Menu"
              accessibilityState={{ expanded: menuOpen }}
              hitSlop={8}
              style={({ pressed }) => [
                styles.hamburgerButton,
                pressed && styles.hamburgerButtonPressed,
              ]}
            >
              {/* sw222/sw231: three bars morph between hamburger
                  (closed) and a right-pointing arrow (open). The
                  outer views rotate/translate each bar; the inner
                  views shrink horizontally (native driver).
                  Top/bottom bars become the arrowhead arms at
                  +42/-42deg whose right ends meet the tip, the
                  middle bar shifts left into the shaft. */}
              <View style={styles.hamburgerGlyph} pointerEvents="none">
                <Animated.View
                  style={[
                    styles.hamburgerBarOuter,
                    {
                      transform: [
                        {
                          translateX: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, 3.5],
                          }),
                        },
                        {
                          translateY: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [-6, -3.8],
                          }),
                        },
                        {
                          rotate: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['0deg', '42deg'],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Animated.View
                    style={[
                      styles.hamburgerBar,
                      menuOpen
                        ? styles.hamburgerBarOpen
                        : styles.hamburgerBarClosed,
                      {
                        transform: [
                          {
                            scaleX: menuMorphAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [1, 0.62],
                            }),
                          },
                        ],
                      },
                    ]}
                  />
                </Animated.View>
                <Animated.View
                  style={[
                    styles.hamburgerBarOuter,
                    {
                      transform: [
                        {
                          translateX: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, -1.5],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Animated.View
                    style={[
                      styles.hamburgerBar,
                      menuOpen
                        ? styles.hamburgerBarOpen
                        : styles.hamburgerBarClosed,
                      {
                        transform: [
                          {
                            scaleX: menuMorphAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [1, 0.9],
                            }),
                          },
                        ],
                      },
                    ]}
                  />
                </Animated.View>
                <Animated.View
                  style={[
                    styles.hamburgerBarOuter,
                    {
                      transform: [
                        {
                          translateX: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, 3.5],
                          }),
                        },
                        {
                          translateY: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [6, 3.8],
                          }),
                        },
                        {
                          rotate: menuMorphAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['0deg', '-42deg'],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Animated.View
                    style={[
                      styles.hamburgerBar,
                      menuOpen
                        ? styles.hamburgerBarOpen
                        : styles.hamburgerBarClosed,
                      {
                        transform: [
                          {
                            scaleX: menuMorphAnim.interpolate({
                              inputRange: [0, 1],
                              outputRange: [1, 0.62],
                            }),
                          },
                        ],
                      },
                    ]}
                  />
                </Animated.View>
              </View>
            </Pressable>
            {menuRailMounted ? (
              <Animated.View
                style={[
                  styles.menuRail,
                  {
                    opacity: menuMorphAnim,
                    transform: [
                      {
                        scale: menuMorphAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0.85, 1],
                        }),
                      },
                      {
                        translateY: menuMorphAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-6, 0],
                        }),
                      },
                    ],
                    transformOrigin: '50% 0%',
                    // sw222 rail frost on web (native frosts via
                    // the BlurView layer under the rgba fill).
                    backdropFilter: 'blur(24px)',
                    WebkitBackdropFilter: 'blur(24px)',
                  },
                ]}
              >
                <BlurView
                  intensity={55}
                  tint="dark"
                  style={styles.menuRailBlur}
                  pointerEvents="none"
                />
                <Animated.View
                  style={[
                    styles.menuRailItemWrap,
                    {
                      opacity: menuRailItemAnims[0],
                      transform: [
                        {
                          translateY: menuRailItemAnims[0].interpolate({
                            inputRange: [0, 1],
                            outputRange: [8, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Pressable
                    ref={settingsRowRef}
                    {...guardInstantPress(settingsRowPress)}
                    onLayout={() => {
                      settingsRowRef.current?.measureInWindow?.((x, y, width, height) => {
                        if (width > 0 && height > 0) {
                          settingsOriginRef.current = { x, y, width, height };
                        }
                      });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Settings"
                    style={({ pressed }) => [
                      styles.menuRailButton,
                      pressed && styles.menuRailButtonPressed,
                    ]}
                  >
                    <Ionicons name="settings-outline" size={22} color="#FFFFFF" />
                  </Pressable>
                </Animated.View>
                <Animated.View
                  style={[
                    styles.menuRailItemWrap,
                    {
                      opacity: menuRailItemAnims[1],
                      transform: [
                        {
                          translateY: menuRailItemAnims[1].interpolate({
                            inputRange: [0, 1],
                            outputRange: [8, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Pressable
                    {...guardInstantPress(restoreRowPress)}
                    accessibilityRole="button"
                    accessibilityLabel="Restore Data"
                    style={({ pressed }) => [
                      styles.menuRailButton,
                      pressed && styles.menuRailButtonPressed,
                    ]}
                  >
                    <Ionicons name="cloud-upload-outline" size={22} color="#FFFFFF" />
                  </Pressable>
                </Animated.View>
                <Animated.View
                  style={[
                    styles.menuRailItemWrap,
                    {
                      opacity: menuRailItemAnims[2],
                      transform: [
                        {
                          translateY: menuRailItemAnims[2].interpolate({
                            inputRange: [0, 1],
                            outputRange: [8, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  <Pressable
                    ref={minigamesRowRef}
                    {...guardInstantPress(minigamesRowPress)}
                    onLayout={() => {
                      minigamesRowRef.current?.measureInWindow?.((x, y, width, height) => {
                        if (width > 0 && height > 0) {
                          minigamesOriginRef.current = { x, y, width, height };
                        }
                      });
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Minigames"
                    style={({ pressed }) => [
                      styles.menuRailButton,
                      pressed && styles.menuRailButtonPressed,
                    ]}
                  >
                    <Ionicons name="game-controller-outline" size={22} color="#FFFFFF" />
                  </Pressable>
                </Animated.View>
              </Animated.View>
            ) : null}
          </View>

          <ViewToggle
            value={activeView}
            onChange={switchView}
            reversed={!scheduleFirst}
            pageProgress={pagerProgress}
            onDragStart={handlePillDragStart}
            onDragProgress={handlePillDragProgress}
            onDragRelease={handlePillDragRelease}
          />

          <View style={styles.headerSideRight}>
            <Pressable
              {...guardInstantPress(searchPress)}
              delayPressIn={65}
              accessibilityRole="button"
              accessibilityLabel="Search"
              accessibilityState={{ selected: searchOpen }}
              hitSlop={8}
              style={({ pressed }) => [
                styles.bareIconButton,
                pressed && styles.bareIconButtonPressed,
              ]}
            >
              <Ionicons
                name="search-outline"
                size={26}
                color={searchOpen ? palette.accentText : palette.text}
              />
            </Pressable>
            <Pressable
              ref={shareBtnRef}
              {...guardInstantPress(overviewPress)}
              delayPressIn={65}
              accessibilityRole="button"
              accessibilityLabel="Assignments overview"
              hitSlop={8}
              style={({ pressed }) => [
                styles.bareIconButton,
                pressed && styles.bareIconButtonPressed,
              ]}
            >
              <Ionicons name="share-outline" size={25} color={palette.text} />
            </Pressable>
          </View>

          {searchMounted ? (
            <View pointerEvents="box-none" style={styles.searchOverlay}>
              <Animated.View
                style={[
                  styles.searchExpanding,
                  {
                    width: searchAnim.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, searchMaxWidth],
                    }),
                    opacity: searchAnim,
                  },
                ]}
              >
                <Ionicons name="search-outline" size={18} color={palette.textFaint} />
                <TextInput keyboardAppearance="dark" inputAccessoryViewID={KEYBOARD_DONE_ACCESSORY_ID}
                  value={searchQuery}
                  onChangeText={(text) => {
                    setSearchQuery(text);
                    syncAccessoryFromField(text);
                  }}
                  onFocus={(event) => {
                    placeCursorAtEnd(event, searchQuery);
                    focusAccessoryTarget(setSearchQuery, searchQuery);
                  }}
                  onBlur={blurAccessoryTarget}
                  placeholder="Search"
                  placeholderTextColor={palette.textFaint}
                  style={styles.searchInput}
                  returnKeyType="search"
                  autoFocus={searchOpen}
                />
                <Pressable
                  {...guardInstantPress(closeSearchPress)}
                  delayPressIn={65}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Close search"
                >
                  <Ionicons name="close" size={23} color={palette.textFaint} />
                </Pressable>
              </Animated.View>
              {searchOpen && normalizedSearch ? (
                <Animated.View
                  style={[
                    styles.searchDropdown,
                    {
                      width: searchMaxWidth,
                      maxHeight: searchDropdownMaxHeight,
                      backdropFilter: 'blur(24px)',
                      WebkitBackdropFilter: 'blur(24px)',
                      opacity: searchDropAnim,
                      transform: [
                        {
                          translateY: searchDropAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [8, 0],
                          }),
                        },
                      ],
                    },
                  ]}
                >
                  {searchResults.length === 0 ? (
                    <View style={styles.searchResultRow}>
                      <Text style={styles.searchResultSub} numberOfLines={1}>
                        No results
                      </Text>
                    </View>
                  ) : (
                    <ScrollView showsVerticalScrollIndicator={false}>
                      {searchResults.map((result, index) => (
                      <Pressable
                        key={result.key}
                        onPress={guardPress(() => handleSearchResultPress(result))}
                        accessibilityRole="button"
                        accessibilityLabel={result.title}
                        style={({ pressed }) => [
                          styles.searchResultRow,
                          pressed && styles.searchResultPressed,
                        ]}
                      >
                        <View style={styles.searchResultHead}>
                          <Ionicons
                            name={
                              result.kind === 'event'
                                ? 'calendar-outline'
                                : result.kind === 'category'
                                  ? 'list-outline'
                                  : 'checkbox-outline'
                            }
                            size={16}
                            color={
                              result.kind === 'event'
                                ? palette.accentText
                                : palette.textFaint
                            }
                          />
                          <Text style={styles.searchResultTitle} numberOfLines={1}>
                            {result.title}
                          </Text>
                        </View>
                        <Text style={styles.searchResultSub} numberOfLines={1}>
                          {result.kind === 'event'
                            ? `Schedule${result.dateISO ? ` ${formatDayHeading(result.dateISO)}` : ''}${result.start ? ` ${result.start}` : ''}`
                            : result.kind === 'category'
                              ? 'Assignments list'
                              : `Assignments ${result.category || ''}${result.todo?.completed ? ' done' : ''}`}
                        </Text>
                        {index < searchResults.length - 1 ? (
                          <View style={styles.searchResultSeparator} />
                        ) : null}
                      </Pressable>
                      ))}
                    </ScrollView>
                  )}
                </Animated.View>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* Version counter: centred on its own line right below
            the Schedule/Tasks/Timer pill. */}
        <Text style={styles.versionText}>Version {APP_VERSION}</Text>

        {activeNotice ? (
          <Banner tone="warn" icon="cloud-offline-outline" message={activeNotice} />
        ) : null}
      </View>

        {/* Tap anywhere outside the search bar/results exits search.
            Sits above the page (zIndex 80) but below the header
            (zIndex 90), so the input, results and header buttons
            keep working while every page tap just closes search. */}
        {searchOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close search"
            onPress={toggleSearch}
            style={styles.searchBackdrop}
          />
        ) : null}

      {/* Page carousel. The outer scroll is locked (no vertical
          movement, no iOS bounce): the fixed-height column inside
          lets only the day-events list (Schedule) and the board
          (Tasks, when it overflows) scroll. */}
      <ScrollView
        style={[styles.scroll, rootBgStyle]}
        contentContainerStyle={[
          styles.content,
          { width: contentWidth, alignSelf: 'center', flexGrow: 1 },
        ]}
        showsVerticalScrollIndicator={false}
        scrollEnabled={false}
        bounces={false}
        alwaysBounceVertical={false}
        onTouchStart={handleViewTouchStart}
        onTouchEnd={handleViewTouchEnd}
      >
        <Animated.View
          {...swipePanResponder.panHandlers}
          {...(Platform.OS === 'web' ? { onMouseDown: handlePageMouseDown } : {})}
          style={[styles.carouselClip, styles.carouselFlex]}
        >
          <Animated.View
            style={[styles.carouselRow, carouselAnimatedStyle, { width: pageInnerWidth * 3, flex: 1 }]}
          >
            <View
              style={[
                styles.carouselPage,
                {
                  width: pageInnerWidth,
                  // Page order follows the starting-screen choice:
                  // Schedule-first (default) or Tasks-first.
                  // Explicit left offsets, NOT flex `order`: iOS/
                  // Fabric does not reliably re-apply order swaps
                  // after mount, which stranded the faded-out
                  // page facing the viewer (blank screen) after
                  // switching the starting screen to Tasks.
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: scheduleFirst ? 0 : pageInnerWidth,
                  // At rest the inactive page is fully invisible and
                  // untouchable (locked on the active page). During
                  // the swish both pages show so the slide reads as
                  // one move, but touches lock; pointerEvents stay
                  // auto during a row drag so the dragged row's
                  // responder survives a mid-drag page flip.
                  // Always painted (sw117): exact-width slots
                  // behind the overflow-hidden clip hide inactive
                  // pages; incoming page visible during drags.
                  opacity: 1,
                },
              ]}
              pointerEvents={
                dragActive || (!swishing && activeView === 'schedule')
                  ? 'auto'
                  : 'none'
              }
            >
            {/* ---------- week calendar ---------- */}
            <Animated.View
              ref={weekCardRef}
              onLayout={measureMonthNav}
              onTouchStartCapture={markMonthGesture}
              {...monthSwipePanResponder.panHandlers}
              {...(Platform.OS === 'web'
                ? {
                    onMouseDownCapture: markMonthGesture,
                    onWheel: handleMonthWheel,
                  }
                : {})}
              style={[
                styles.weekCard,
                {
                  transform: [{ translateX: weekSlide }],
                  opacity: weekSlide.interpolate({
                    inputRange: [-28, 0, 28],
                    outputRange: [0.35, 1, 0.35],
                  }),
                },
              ]}
            >
              <View style={styles.weekNav}>
                <IconButton
                  name="chevron-back"
                  immediate={false}
                  onPress={() => (calendarOpen ? goCalendarMonth(-1) : goWeek(-1))}
                  label={calendarOpen ? 'Previous month' : 'Previous week'}
                  size={25}
                  style={styles.weekNavButton}
                />
                <View
                  ref={monthNavRef}
                  onLayout={measureMonthNav}
                  onTouchStartCapture={markMonthLabelGesture}
                  style={styles.weekNavCenter}
                  {...(Platform.OS === 'web'
                    ? {
                        onMouseDownCapture: markMonthLabelGesture,
                        onWheel: handleMonthWheel,
                      }
                    : {})}
                >
                  <MonthLabel
                    currentMonthKey={selectedISO.slice(0, 7)}
                    onSwishStart={() => {
                      monthSwishRef.current = true;
                    }}
                    onSwishEnd={() => {
                      monthSwishRef.current = false;
                    }}
                  />
                </View>
                <IconButton
                  name="chevron-forward"
                  immediate={false}
                  onPress={() => (calendarOpen ? goCalendarMonth(1) : goWeek(1))}
                  label={calendarOpen ? 'Next month' : 'Next week'}
                  size={25}
                  style={styles.weekNavButton}
                />
              </View>

              <WeekCalendar
                events={events}
                selectedISO={selectedISO}
                todayISO={today}
                showSelection={selectionBubbleOn}
                onSelect={selectDay}
                expanded={calendarOpen}
                onToggleExpanded={() => setCalendarOpen((v) => !v)}
                onTouchStartCapture={markMonthGesture}
              />
            </Animated.View>

            {/* ---------- selected day ---------- */}
            {/* Day section (heading + event cards / "Nothing
                scheduled"): OUTSIDE the schedule container, so
                sideways swipes here go to the Tasks page - only
                swipes starting inside the week card above page
                the month. */}
            <View style={styles.daySection}>
            <View style={styles.dayHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.dayTitle}>
                  {formatDayHeading(selectedISO)}
                </Text>
                {visibleDayEvents.length > 0 ? (
                  <Text style={styles.dayCount}>
                    {`${visibleDayEvents.length} event${visibleDayEvents.length > 1 ? 's' : ''}`}
                  </Text>
                ) : null}
              </View>

              <Pressable
                onPress={guardPress(openCreateEvent)}
                delayPressIn={65}
                accessibilityRole="button"
                accessibilityLabel="Add event"
                style={({ pressed }) => [
                  styles.addChip,
                  pressed && styles.chipPressed,
                ]}
              >
                <AccentGlossFill />
                <Ionicons name="add" size={20} color={palette.onAccent} />
                <Text style={styles.addChipText}>Add event</Text>
              </Pressable>
            </View>

            {/* Only this events list scrolls (and only when the
                day's events overflow the space left below the
                calendar card - with few/no events it cannot move). */}
            <ScrollView
              bounces={false}
              alwaysBounceVertical={false}
              scrollEnabled={!creatorSheetOpen}
              showsVerticalScrollIndicator
              indicatorStyle="white"
              style={styles.dayScroll}
              contentContainerStyle={styles.fabClearance}
            >
            {eventStatus === 'loading' && events.length === 0 ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator color={palette.accent} size="small" />
              </View>
            ) : visibleDayEvents.length === 0 ? null : (
              <View style={styles.list}>
                {(showAllDayEvents
                  ? visibleDayEvents
                  : visibleDayEvents.slice(0, 6)
                ).map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    onEdit={openEditEvent}
                    onQuickEdit={openQuickEditEvent}
                    onDelete={handleDeleteEvent}
                    highlighted={
                      searchHighlight?.kind === 'event' &&
                      String(searchHighlight.id) === String(event.id)
                    }
                  />
                ))}
                {visibleDayEvents.length > 6 && !showAllDayEvents ? (
                  <Pressable
                    onPress={guardPress(() => setShowAllDayEvents(true))}
                    delayPressIn={65}
                    accessibilityRole="button"
                    accessibilityLabel={`Show all ${visibleDayEvents.length} events`}
                    style={({ pressed }) => [
                      styles.showMoreButton,
                      pressed && styles.chipPressed,
                    ]}
                  >
                    <Text style={styles.showMoreButtonText}>
                      Show all {visibleDayEvents.length} events
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            </ScrollView>
            </View>
            </View>
            <View
              style={[
                styles.carouselPage,
                {
                  width: pageInnerWidth,
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: scheduleFirst ? pageInnerWidth : 0,
                  opacity: 1,
                },
              ]}
              pointerEvents={
                dragActive || (!swishing && activeView === 'todos')
                  ? 'auto'
                  : 'none'
              }
            >
            {/* ---------- to-do board ---------- */}
            {editMode || scopedEditKey ? (
              <Animated.View
                style={[
                  styles.editModeRow,
                  {
                    opacity: editModeDropAnim.interpolate({
                      inputRange: [0, 0.35, 1],
                      outputRange: [0, 1, 1],
                    }),
                    transform: [
                      {
                        translateY: editModeDropAnim.interpolate({
                          inputRange: [0, 1],
                          // Starts tucked up behind the top pill
                          // (header), drops down to its place.
                          outputRange: [-72, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <View style={styles.editModeLabel}>
                  <Text style={styles.editModeText}>Edit Mode</Text>
                  <Ionicons name="checkmark" size={16} color={palette.accent} />
                </View>
                <Animated.View
                  style={{ transform: [{ scale: editDonePopAnim }] }}
                >
                  <Pressable
                    onPress={guardPress(handleEditDonePress)}
                    delayPressIn={65}
                    accessibilityRole="button"
                    accessibilityLabel="Done editing tasks"
                    style={({ pressed }) => [
                      styles.doneButton,
                      pressed && styles.chipPressed,
                    ]}
                  >
                    <Text style={styles.doneButtonText}>Done</Text>
                  </Pressable>
                </Animated.View>
              </Animated.View>
            ) : null}

            {deleteMode || scopedDeleteKey ? (
              <Animated.View
                style={[
                  styles.editModeRow,
                  {
                    opacity: deleteModeDropAnim.interpolate({
                      inputRange: [0, 0.35, 1],
                      outputRange: [0, 1, 1],
                    }),
                    transform: [
                      {
                        translateY: deleteModeDropAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [-72, 0],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <View style={styles.editModeLabel}>
                  <Text style={styles.editModeText}>Delete Mode</Text>
                  <Ionicons name="trash-outline" size={16} color="#EF4444" />
                </View>
                <Animated.View
                  style={{ transform: [{ scale: editDonePopAnim }] }}
                >
                  <Pressable
                    onPress={guardPress(handleDeleteDonePress)}
                    delayPressIn={65}
                    accessibilityRole="button"
                    accessibilityLabel="Done deleting tasks"
                    style={({ pressed }) => [
                      styles.doneButton,
                      pressed && styles.chipPressed,
                    ]}
                  >
                    <Text style={styles.doneButtonText}>Done</Text>
                  </Pressable>
                </Animated.View>
              </Animated.View>
            ) : null}

            {todoStatus === 'loading' && todos.length === 0 ? (
              <View style={styles.loadingWrap}>
                <ActivityIndicator color={palette.accent} size="small" />
              </View>
            ) : (
              <ScrollView
                bounces={false}
                alwaysBounceVertical={false}
                scrollEnabled={!creatorSheetOpen}
                showsVerticalScrollIndicator
                indicatorStyle="white"
                style={styles.boardScroll}
                contentContainerStyle={styles.fabClearance}
              >
              <TodoBoard
                todos={filteredTodos}
                deleteMode={deleteMode}
                editMode={editMode}
                showCheckedBelow={appSettings.showCheckedBelow !== false}
                columns={appSettings.columns || 'two'}
                textScale={TEXT_SCALES[appSettings.textSize] || 1}
                searchQuery={searchQuery}
                onToggle={handleToggleTodo}
                onRenameTodo={handleRenameTodo}
                onEnterEditMode={enterScopedEdit}
                onEnterDeleteMode={enterScopedDelete}
                onGlobalEditMode={enableEditMode}
                onGlobalDeleteMode={enableDeleteMode}
                editCategoryKey={scopedEditKey}
                deleteCategoryKey={scopedDeleteKey}
                emptyGroups={savedCategories}
                todoOrder={todoOrder}
                onReorderTodos={handleReorderTodos}
                onMoveTodoToCategory={handleMoveTodoToCategory}
                onDelete={handleDeleteTodo}
                onDeleteCategory={handleDeleteCategory}
                onRenameCategory={handleRenameCategory}
                onDropTodoOnDate={handleDropTodoOnDate}
                onAdd={openCreateTodo}
                onAddTodoToCategory={handleAddTodoToCategory}
                highlightedTodoId={
                  searchHighlight?.kind === 'todo' ? searchHighlight.id : null
                }
                highlightedCategoryKey={
                  searchHighlight?.kind === 'category'
                    ? searchHighlight.key
                    : null
                }
              />
              </ScrollView>
            )}
            </View>

            <View
              style={[
                styles.carouselPage,
                {
                  width: pageInnerWidth,
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  // Timer is always the last page on the right,
                  // whichever way Schedule/Tasks are ordered.
                  left: pageInnerWidth * 2,
                  opacity: 1,
                },
              ]}
              pointerEvents={
                dragActive || (!swishing && activeView === 'timer')
                  ? 'auto'
                  : 'none'
              }
            >
              <TimerPage events={events} />
            </View>
          </Animated.View>
        </Animated.View>
      </ScrollView>

      {/* sw222: tap-outside layer for the menu rail. Sits under
          the header (zIndex 90), so the hamburger button and rail
          stay tappable; any other tap closes the rail and morphs
          the arrow back into bars. */}
      {menuRailMounted ? (
        <Pressable
          style={styles.menuRailBackdrop}
          onPress={closeMenu}
          accessibilityRole="button"
          accessibilityLabel="Close menu"
        />
      ) : null}

      <CrossPageDragGhost />

      {/* iOS keyboard accessory (Done button); null on web/Android. */}
      <KeyboardDoneAccessory />

      {/* ---------- toast ---------- */}
      {toast ? (
        <Animated.View
          style={[
            styles.toast,
            { bottom: insets.bottom + spacing.xxl + 58, opacity: toastAnim },
          ]}
        >
          <BlurView intensity={50} tint="dark" style={styles.toastBlur} pointerEvents="none" />
          <Text style={styles.toastText}>{toast}</Text>
        </Animated.View>
      ) : null}

      {showLiveUpdate ? (
        <LiveUpdateBanner
          buildLabel={BUILD_LABEL}
          bottom={insets.bottom + spacing.xl}
          onDismiss={dismissLiveUpdate}
        />
      ) : null}

      {assignmentAddedNonce > 0 ? (
        <LiveUpdateBanner
          key={assignmentAddedNonce}
          message="Assignment added"
          badgeColor={palette.success}
          iconColor="#FFFFFF"
          accessibilityLabel="Assignment added. Tap to dismiss."
          bottom={insets.bottom + spacing.xl}
          onDismiss={() => setAssignmentAddedNonce(0)}
        />
      ) : null}

      <EventEditor
        visible={eventEditorOpen}
        initial={editingEvent}
        defaultDate={selectedISO}
        onClose={closeEventEditor}
        onSave={handleSaveEvent}
        onDelete={handleDeleteEvent}
      />

      {/* sw193: keyed by event id so the sheet's drafts re-seed
          from the tapped event on every open. */}
      <EventDetailSheet
        key={quickEditEvent ? String(quickEditEvent.id) : 'none'}
        visible={Boolean(quickEditEvent)}
        event={quickEditEvent}
        onClose={closeQuickEditEvent}
        onSave={handleQuickEditSave}
      />

      <TodoEditor
        visible={todoEditorOpen}
        initialCategory={todoPreset.category}
        initialColor={todoPreset.colorKey}
        initialTodo={editingTodo}
        categories={todoCategories}
        onClose={closeTodoEditor}
        onSave={handleSaveTodo}
      />

      <TodoQuickAdd
        visible={quickAddOpen}
        categories={todoCategories}
        onClose={() => setQuickAddOpen(false)}
        onAdd={handleQuickAddTodo}
      />

      <TodoCategoryCreator
        visible={newCategoryOpen}
        onClose={() => setNewCategoryOpen(false)}
        onCreate={handleCreateCategory}
      />

      <SettingsSheet
        visible={settingsOpen}
        origin={settingsOrigin}
        startView={startView}
        settings={appSettings}
        onToggleSetting={handleToggleSetting}
        onSelect={handleSelectStartView}
        onClose={() => setSettingsOpen(false)}
      />

      <ConfirmDialog
        visible={Boolean(confirmState)}
        title={confirmState?.title}
        message={confirmState?.message}
        confirmLabel={confirmState?.confirmLabel || 'Delete'}
        light={appSettings.darkMode === false}
        onConfirm={() => settleConfirm(true)}
        onCancel={() => settleConfirm(false)}
      />

      <RestoreDataSheet
        visible={restoreOpen}
        onClose={() => { setRestoreOpen(false); clearPendingSharedImage(); }}
        onSave={handleSaveRestoreData}
        currentText={buildTodoShareText(todos)}
      />

      <StorageWars
        visible={storageWarsOpen}
        onClose={() => setStorageWarsOpen(false)}
      />

      <MinigamesSheet
        visible={minigamesOpen}
        origin={minigamesOrigin}
        onClose={() => setMinigamesOpen(false)}
        onOpenStorageWars={handleOpenStorageWars}
      />

      <AssignmentsOverview
        visible={overviewOpen}
        origin={shareOrigin}
        groups={overviewGroups}
        onClose={() => setOverviewOpen(false)}
        onShare={handleShareAssignments}
      />

      {/* ---------- floating buttons ---------- */}
      {activeView === 'todos' ? (
        <Pressable
          onPress={() => {
            if (searchOpen) {
              toggleSearch();
              return;
            }
            closeMenu();
            setNewCategoryOpen(true);
          }}
          accessibilityRole="button"
          accessibilityLabel="New category"
            hitSlop={10}
          style={({ pressed }) => [
            styles.newCategoryFab,
            { right: fabInset + 84, bottom: insets.bottom + spacing.xl },
            pressed && styles.fabPressed,
          ]}
        >
          <View style={styles.categoryIcon}>
            {[0, 1, 2].map((row) => (
              <View key={row} style={styles.categoryIconLineRow}>
                <View style={styles.categoryIconDot} />
                <View style={styles.categoryIconBar} />
              </View>
            ))}
          </View>
        </Pressable>
      ) : null}

      <AlarmChimeOverlay />

      {firedAlarm ? (
        <View
          style={[styles.firedAlarmBanner, { top: insets.top + spacing.md }]}
          accessibilityRole="alert"
        >
          <View style={styles.firedAlarmTextWrap}>
            <Text style={styles.firedAlarmTime} numberOfLines={1}>
              {firedAlarm.hour != null
                ? `${firedAlarm.hour}:${String(firedAlarm.minute ?? 0).padStart(2, '0')} ${firedAlarm.period || ''}`.trim()
                : firedAlarm.label}
            </Text>
            <Text style={styles.firedAlarmLabel} numberOfLines={1}>
              {firedAlarm.label}
            </Text>
          </View>
          <Pressable
            onPress={() => scheduleSnooze(firedAlarm)}
            accessibilityRole="button"
            accessibilityLabel="Restart alarm (snooze)"
            style={styles.firedAlarmRestartBtn}
          >
            <Ionicons name="refresh" size={20} color="#FFFFFF" />
          </Pressable>
          <Pressable
            onPress={() => setFiredAlarm(null)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss alarm"
            style={styles.firedAlarmDismissBtn}
          >
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </Pressable>
        </View>
      ) : null}

      {activeView !== 'timer' ? (
      <Pressable
        ref={fabRef}
        onPress={guardPress(openCreateForActiveView)}
        delayPressIn={65}
        onPressIn={handleFabPressIn}
        onPressOut={handleFabPressOut}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel={activeView === 'todos' ? 'Add assignment' : 'Add event'}
        style={{
          position: 'absolute',
          right: fabInset,
          bottom: insets.bottom + spacing.xl,
          zIndex: 60,
          elevation: 60,
        }}
      >
        <Animated.View
          style={[
            styles.fab,
            {
              transform: [{ scale: fabScaleAnim }, { scale: fabHotAnim }],
            },
          ]}
        >
          <AccentGlossFill />
          <Ionicons name="add" size={32} color={palette.onAccent} />
        </Animated.View>
      </Pressable>
      ) : null}
    </View>
    </ThemeContext.Provider>
  );
}

/* ------------------------------------------------------------------ */

function Banner({ message, tone = 'info', icon = 'information-circle-outline' }) {
  const palette = useTheme();
  const styles = palette === paletteLight ? stylesLight : stylesDark;
  const isWarn = tone === 'warn';
  return (
    <View style={[styles.banner, isWarn && styles.bannerWarn]}>
      <Ionicons
        name={icon}
        size={15}
        color={isWarn ? palette.warning : palette.accentText}
      />
      <Text style={[styles.bannerText, isWarn && styles.bannerTextWarn]}>
        {message}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */

function createStyles(palette) {
  return StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: palette.bg,
    userSelect: 'none',
  },
  // Fired-alarm top banner (app root, all pages): alarm time +
  // label on the left, restart (snooze) + dismiss on the right.
  firedAlarmBanner: {
    position: 'absolute',
    left: spacing.lg,
    right: spacing.lg,
    zIndex: 100,
    elevation: 100,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1C1C1E',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 12,
    ...shadow.fab,
  },
  firedAlarmTextWrap: {
    flex: 1,
    marginRight: 12,
  },
  firedAlarmTime: {
    fontSize: 20,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  firedAlarmLabel: {
    fontSize: 14,
    color: '#8E8E93',
    marginTop: 2,
  },
  firedAlarmRestartBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  firedAlarmDismissBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2C2C2E',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 8,
  },
  scroll: {
    flex: 1,
    backgroundColor: palette.bg,
  },
  content: {
    paddingHorizontal: spacing.lg,
    // No bottom padding here: the carousel pages fill the full
    // height to the screen bottom. Schedule/Tasks scroll lists
    // reserve their own clearance for the floating + (fabClearance).
  },
  // Fixed top-bar wrapper (outside the locked outer scroll): same
  // horizontal inset the old scroll content gave the header row.
  headerWrap: {
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    // sw174: the stacking lift must live HERE, on the root-level
    // sibling that competes with the search backdrop (80) and the
    // page carousel. The inner headerRow's zIndex 90 cannot lift
    // across this wrapper on iOS, so the search results dropdown
    // (which overflows the header into the carousel area) was
    // painted over by the later carousel sibling again.
    position: 'relative',
    zIndex: 90,
  },
  // Schedule day section + its events scroll region, and the Tasks
  // board scroll region: bounded flex heights so ONLY these inner
  // lists can scroll (and only when their content overflows);
  // the containers themselves never move up/down.
  daySection: {
    flex: 1,
    minHeight: 0,
  },
  dayScroll: {
    flex: 1,
    minHeight: 0,
  },
  // Bottom clearance inside the Schedule/Tasks scroll lists so
  // the last row can scroll fully clear of the floating + button
  // (the pages themselves now reach the screen bottom).
  fabClearance: {
    paddingBottom: spacing.xxxl + 84,
  },
  boardScroll: {
    flex: 1,
    minHeight: 0,
  },

  /* top bar */
  versionText: {
    textAlign: 'center',
    fontSize: 12,
    color: palette.textFaint,
    marginTop: spacing.xs,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    // Above the page carousel: the search dropdown overflows the
    // header, and without this the later carousel sibling paints
    // over it on iOS (nested zIndex cannot lift it across).
    position: 'relative',
    zIndex: 90,
  },
  headerSideLeft: {
    flex: 1,
    alignItems: 'flex-start',
  },
  headerSideRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  headerGlassButton: {
    width: 44,
    height: 44,
    flexShrink: 1,
  },
  /* Hamburger: three morphing bars (sw222 — ≡ closed, ← open),
     no glass bubble behind it, same 44px touch target as before. */
  hamburgerButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hamburgerButtonPressed: {
    opacity: 0.65,
  },
  hamburgerGlyph: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hamburgerBarOuter: {
    position: 'absolute',
    left: 2,
    top: 10.75,
    width: 20,
    height: 2.5,
  },
  hamburgerBar: {
    width: 20,
    height: 2.5,
    borderRadius: 1.25,
  },
  hamburgerBarClosed: {
    backgroundColor: palette.text,
  },
  hamburgerBarOpen: {
    backgroundColor: palette.accentText,
  },
  /* sw222: floating vertical icon rail anchored below the
     hamburger button (-2 left centres the 48px rail on the 44px
     button; 52 top = button height + 8 gap). Frosted dark glass;
     the BlurView layer frosts on native, backdropFilter on web. */
  menuRail: {
    position: 'absolute',
    left: -2,
    top: 52,
    width: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(34, 34, 38, 0.9)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
    paddingVertical: 4,
    alignItems: 'center',
    gap: 2,
    zIndex: 100,
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  menuRailBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 24,
    overflow: 'hidden',
  },
  menuRailItemWrap: {
    width: 40,
    height: 40,
  },
  menuRailButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuRailButtonPressed: {
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  menuRailBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 80,
  },
  /* Search/share: bare icons, no glass bubble (same as hamburger). */
  bareIconButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bareIconButtonPressed: {
    opacity: 0.65,
  },
  searchOverlay: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingRight: 100,
  },
  searchBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 80,
  },
  searchExpanding: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: spacing.md,
    borderRadius: 20,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: palette.text,
    userSelect: 'auto',
    outlineStyle: 'none',
  },
  // sw198: same frosted dark glass as every AnchoredPopover menu.
  searchDropdown: {
    position: 'absolute',
    top: 54,
    right: 100,
    backgroundColor: 'rgba(34, 34, 38, 0.88)',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    overflow: 'hidden',
    zIndex: 80,
    shadowColor: '#000000',
    shadowOpacity: 0.45,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
    elevation: 12,
  },
  searchResultRow: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
  },
  searchResultPressed: {
    backgroundColor: palette.surface3,
  },
  searchResultHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  searchResultTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '600',
    color: palette.text,
  },
  searchResultSub: {
    fontSize: 12,
    color: palette.textDim,
    marginLeft: 24,
    // Same gap the old in-row divider line occupied (its margins),
    // now just empty spacing between title and sub-label.
    marginTop: 10,
  },
  searchResultSeparator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: palette.separator,
    marginTop: 8,
    marginHorizontal: -spacing.md,
  },

  /* banners */
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: palette.surface2,
    overflow: 'hidden',
  },
  bannerWarn: {
    backgroundColor: palette.surface2,
  },
  bannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '500',
    color: palette.textDim,
  },
  bannerTextWarn: {
    color: palette.warning,
  },

  /* week card */
  weekCard: {
    // sw171: sit closer under the Version line (8pt gap, was 16pt).
    marginTop: spacing.sm,
    padding: spacing.md,
    borderRadius: 10,
    backgroundColor: palette.surface,
  },
  weekNav: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  weekNavButton: {
    width: 44,
    height: 44,
    flexShrink: 0,
  },
  weekNavCenter: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    paddingTop: 1,
  },

  /* day section */
  dayHeader: {
    flexDirection: 'row',
    // Top-aligned so the Add event button can centre on the
    // heading line itself (not on heading + count together).
    alignItems: 'flex-start',
    marginTop: spacing.xl,
    marginBottom: spacing.md,
  },
  dayTitle: {
    fontSize: 26,
    fontWeight: '600',
    letterSpacing: -0.3,
    lineHeight: 32,
    color: palette.text,
  },
  dayCount: {
    fontSize: 14,
    color: palette.textDim,
    marginTop: 2,
  },
  addChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 20,
    height: 44,
    // Centres the 44pt button on the 32pt heading line next to
    // it (Today / Fri, 1 Jan), whatever sits under the heading.
    marginTop: -6,
    borderRadius: radius.pill,
    // Blue gloss fill is the AccentGlossFill child (full-surface sheen).
    overflow: 'hidden',
  },
  addChipText: {
    fontSize: 15,
    fontWeight: '600',
    color: palette.onAccent,
  },
  chipPressed: {
    opacity: 0.82,
    transform: [{ scale: 0.98 }],
  },

  /* todo delete mode: bar reuses editModeRow/editModeLabel styles (sw220) */
  /* Plain edit-mode label row: no rectangle container. The
     "Edit Mode" word + tick sit immediately left of Done; the pair
     is centred as a group in the middle of the line, on the same
     line and vertically centred with each other. */
  editModeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    // sw171: match the closer-to-Version top spacing.
    marginTop: spacing.sm,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.md,
  },
  editModeLabel: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  editModeText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
  },
  doneButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    backgroundColor: palette.accent,
    overflow: 'hidden',
  },
  doneButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.onAccent,
  },

  /* lists */
  list: {
    gap: spacing.sm,
  },
  showMoreButton: {
    alignSelf: 'center',
    marginTop: spacing.xs,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    backgroundColor: palette.surface2,
  },
  showMoreButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.accentText,
  },
  loadingWrap: {
    paddingVertical: spacing.xxxl,
    alignItems: 'center',
  },

  carouselClip: {
    width: '100%',
    overflow: 'hidden',
    // No grab cursor over the pages: the hand only shows when
    // hovering an actual drag handle (Tasks row hamburgers).
  },
  // The carousel column fills the (fixed) viewport height below
  // the top bar, so pages are height-bounded and only inner
  // regions (day events / board) ever scroll.
  carouselFlex: {
    flex: 1,
  },
  carouselRow: {
    flexDirection: 'row',
  },
  carouselPage: {
    // Never let the flex row shrink a page to fit: pages must stay
    // exactly one window wide so the resting offset lines them up
    // edge-to-edge with no overlap.
    flexShrink: 0,
    flexGrow: 0,
  },
  /* floating buttons */
  fab: {
    width: 68,
    height: 68,
    borderRadius: 34,
    // Blue gloss fill is the AccentGlossFill child (full-surface sheen).
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...shadow.fab,
  },
  fabPressed: {
    transform: [{ scale: 0.94 }],
    opacity: 0.92,
  },
  newCategoryFab: {
    position: 'absolute',
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    // Matte grey, no gloss sheen (unlike the blue +).
    backgroundColor: palette.surface3,
    overflow: 'hidden',
    ...shadow.card,
  },
  categoryIcon: {
    gap: 4,
  },
  categoryIconLineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  categoryIconDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: palette.textFaint,
  },
  categoryIconBar: {
    width: 23,
    height: 6,
    borderRadius: 3,
    backgroundColor: palette.textFaint,
  },
  modeBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    overflow: 'hidden',
    backgroundColor: palette.material,
  },
  modeBlurDelete: {
    backgroundColor: palette.dangerSoft,
  },

  /* toast */
  toast: {
    position: 'absolute',
    alignSelf: 'center',
    maxWidth: 340,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.pill,
    overflow: 'hidden',
    ...shadow.card,
  },
  toastBlur: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.separator,
    overflow: 'hidden',
    backgroundColor: palette.materialStrong,
  },
  toastText: {
    fontSize: 13,
    fontWeight: '600',
    color: palette.text,
    textAlign: 'center',
  },
  });
}

const stylesDark = createStyles(paletteDark);
const stylesLight = createStyles(paletteLight);
