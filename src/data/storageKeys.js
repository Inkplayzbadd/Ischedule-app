/**
 * sw241: CENTRAL STORAGE REGISTRY — the single source of truth for
 * every AsyncStorage key in the app.
 *
 * WARNING — FROZEN KEYS: the key strings below must NEVER be
 * renamed, version-bumped, or cleared. They are the exact keys
 * already holding sideloaded users' data (Capacitor AsyncStorage
 * on the installed iPhone app, plus each web origin's storage).
 * Changing a string here would orphan existing data; clearing
 * one would destroy it. Updates and live-reloads must keep
 * reading and writing these exact keys forever.
 *
 * Pattern for any NEW persisted state:
 *   1. Register a NEW dedicated key here first, shaped
 *      `@ischedule/<feature>/v1` (add one named constant plus its
 *      entry in STORAGE_KEYS below). Never reuse or repurpose an
 *      existing key for a different shape of data.
 *   2. In the owning component, load that key once on mount
 *      behind a `loaded` flag/ref, and only start persisting
 *      after the load finished — so the initial default state
 *      can never overwrite stored data before it is read.
 *   3. Seed defaults ONLY when the key was never written
 *      (stored `null`); a previously stored value (including an
 *      empty array/object) is always restored verbatim.
 *   4. Persist by merging onto the stored/current value where
 *      partial writes are possible, and never call removeItem /
 *      clear on registered keys.
 *
 * Consumers: localStore.js (events/todos/categories/settings/
 * order/recent colours/timetable/bus stops), TimerPage.js (alarms/timers),
 * StorageWars.js (game save), and scripts/write-build-info.js
 * (buildTag) all import/reference the constants below.
 */

export const EVENTS = '@ischedule/events/v2';
export const TODOS = '@ischedule/todos/v2';
export const EMPTY_CATEGORIES = '@ischedule/emptyCategories/v2';
export const SETTINGS = '@ischedule/settings/v2';
export const TODO_ORDER = '@ischedule/todoOrder/v2';
export const RECENT_COLORS = '@ischedule/recentColors/v2';
export const TIMER_ALARMS = '@ischedule/timerAlarms/v1';
export const TIMERS = '@ischedule/timers/v1';
export const STORAGE_WARS = '@ischedule/storagewars/v1';
export const BUILD_TAG = '@ischedule/buildTag/v1';
// sw249: saved weekly timetable template (class list scanned or
// typed in TimetableScannerSheet, shown by TimetableViewSheet).
// NEW key - no existing data lives under it.
export const TIMETABLE = '@ischedule/timetable/v1';
// sw253: saved bus stops for the Live SG Bus Timings sheet.
// NEW key - no existing data lives under it.
export const BUS_STOPS = '@ischedule/busStops/v1';

export const STORAGE_KEYS = Object.freeze({
  EVENTS,
  TODOS,
  EMPTY_CATEGORIES,
  SETTINGS,
  TODO_ORDER,
  RECENT_COLORS,
  TIMER_ALARMS,
  TIMERS,
  STORAGE_WARS,
  BUILD_TAG,
  TIMETABLE,
  BUS_STOPS,
});

export default STORAGE_KEYS;
