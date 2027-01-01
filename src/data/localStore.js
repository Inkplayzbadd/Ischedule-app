import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_TODO_COLOR } from '../theme';
import {
  EVENTS,
  TODOS,
  EMPTY_CATEGORIES,
  SETTINGS,
  TODO_ORDER,
  RECENT_COLORS,
  TIMETABLE,
  BUS_STOPS,
} from './storageKeys';

// sw241: all key strings live in ./storageKeys.js (the central
// registry) — the constants below keep their historical local
// names (KEY, TODO_KEY, ...) so the read/write code is unchanged.
// sw226: FROZEN KEYS — never rename, version-bump, or clear any
// of them in a live update: the installed iPhone app (Capacitor
// AsyncStorage) must keep 100% of the user's events, tasks,
// categories, settings, todo order and recent colours across
// every update and every live-reload (checkForNewBuild in App.js
// only reloads the page; it never touches storage). New data
// must go under NEW registered keys; these keep being
// read/written exactly as-is.
// Each origin (Vercel web, Capacitor, Arena preview) has its own
// storage, so a fresh origin naturally starts from clean
// defaults while existing installs keep everything.
// readEmptyCategories seeds the single default 'To-do' container
// only when nothing was ever written under its key.
const KEY = EVENTS;
const TODO_KEY = TODOS;
const EMPTY_CATEGORY_KEY = EMPTY_CATEGORIES;
const SETTINGS_KEY = SETTINGS;
const TODO_ORDER_KEY = TODO_ORDER;
const RECENT_COLORS_KEY = RECENT_COLORS;
const TIMETABLE_KEY = TIMETABLE;
const BUS_STOPS_KEY = BUS_STOPS;

/**
 * Local mirror of the schedule. Used when Supabase is not configured and as an
 * offline cache so the UI still renders something meaningful if a sync fails.
 */
export async function readLocalEvents() {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export async function writeLocalEvents(events) {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(events));
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
  }
}

// sw226: no clear/remove helpers for frozen keys — user data must
// survive every update; removal paths would only risk wiping it.

export async function readLocalTodos() {
  try {
    const raw = await AsyncStorage.getItem(TODO_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export async function writeLocalTodos(todos) {
  try {
    await AsyncStorage.setItem(TODO_KEY, JSON.stringify(todos));
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
  }
}

/** Saved category boxes. Persisted even when a category has no assignments. */
export async function readEmptyCategories() {
  try {
    const raw = await AsyncStorage.getItem(EMPTY_CATEGORY_KEY);
    if (raw === null) {
      // Fresh install (nothing ever written): start with the one
      // default 'To-do' container. A stored empty array (the user
      // deleted every box) stays empty - no resurrection.
      return [
        {
          key: 'To-do'.toUpperCase(),
          category: 'To-do',
          colorKey: DEFAULT_TODO_COLOR,
        },
      ];
    }
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const categories = [];
    for (const item of parsed) {
      if (!item || typeof item.category !== 'string' || !item.category.trim()) continue;
      const category = item.category.replace(/\s+/g, ' ').trim();
      const key = category.toUpperCase();
      if (seen.has(key)) continue;
      seen.add(key);
      categories.push({
        key,
        category,
        colorKey: typeof item.colorKey === 'string' && item.colorKey ? item.colorKey : 'blue',
      });
    }
    return categories;
  } catch (e) {
    return [];
  }
}

export async function writeEmptyCategories(categories) {
  try {
    await AsyncStorage.setItem(EMPTY_CATEGORY_KEY, JSON.stringify(categories));
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
  }
}

/**
 * Manual per-category task order, from dragging tasks with their row
 * hamburger handles: { [categoryKey]: [todoId, ...] } in display order.
 * Ids not listed keep their natural order after the listed ones.
 */
export async function readTodoOrder() {
  try {
    const raw = await AsyncStorage.getItem(TODO_ORDER_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const order = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) continue;
      const ids = [];
      const seen = new Set();
      for (const id of value) {
        const sid = String(id);
        if (!sid || seen.has(sid)) continue;
        seen.add(sid);
        ids.push(sid);
      }
      if (ids.length > 0) order[String(key)] = ids;
    }
    return order;
  } catch (e) {
    return {};
  }
}

export async function writeTodoOrder(order) {
  try {
    await AsyncStorage.setItem(TODO_ORDER_KEY, JSON.stringify(order || {}));
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
  }
}

/** App settings (Main Settings sheet). `startView` is the screen
 * shown first on launch; the rest mirror the screenshot-style
 * settings: checked items sink below open ones, new items can land
 * on top, the Tasks board grid can run 1-3 columns wide, main text
 * scales small/default/large/xlarge, destructive deletes ask first,
 * and the app's dark palette can give way to the light one. */
export const DEFAULT_APP_SETTINGS = {
  startView: 'schedule',
  showCheckedBelow: true,
  addItemsToTop: true,
  confirmDelete: true,
  darkMode: true,
  columns: 'two',
  textSize: 'default',
};

function normalizeAppSettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const boolOrDefault = (value) =>
    value === undefined || value === null ? true : Boolean(value);
  return {
    startView: src.startView === 'todos' ? 'todos' : 'schedule',
    showCheckedBelow: boolOrDefault(src.showCheckedBelow),
    addItemsToTop: boolOrDefault(src.addItemsToTop),
    confirmDelete: boolOrDefault(src.confirmDelete),
    darkMode: boolOrDefault(src.darkMode),
    columns: src.columns === 'one' || src.columns === 'three' ? src.columns : 'two',
    textSize:
      src.textSize === 'small' || src.textSize === 'large' || src.textSize === 'xlarge'
        ? src.textSize
        : 'default',
  };
}

export async function readAppSettings() {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    return normalizeAppSettings(JSON.parse(raw));
  } catch (e) {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export async function writeAppSettings(settings) {
  try {
    // Merge onto the stored values so partial writes (e.g. only
    // startView from the Apply-changes flow) never reset the rest.
    const current = await readAppSettings();
    const merged = normalizeAppSettings({ ...current, ...(settings || {}) });
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(merged));
    return merged;
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
    return null;
  }
}

/** Last 3 colours the user picked anywhere (preset keys or hex), most
 * recent first — shown beside the preset swatches in every palette. */
export async function readRecentColors() {
  try {
    const raw = await AsyncStorage.getItem(RECENT_COLORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 3) : [];
  } catch (e) {
    return [];
  }
}

export async function writeRecentColors(colors) {
  try {
    await AsyncStorage.setItem(
      RECENT_COLORS_KEY,
      JSON.stringify((colors || []).slice(0, 3)),
    );
  } catch (e) {
    // Cache writes are best-effort; recents are a convenience only.
  }
}

/** Saved weekly timetable template (sw249): the class list last
 * imported from TimetableScannerSheet, shown by
 * TimetableViewSheet. Empty array until the first import; never
 * seeded - a stored empty array (cleared timetable) stays empty. */
export async function readSavedTimetable() {
  try {
    const raw = await AsyncStorage.getItem(TIMETABLE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

export async function writeSavedTimetable(classes) {
  try {
    await AsyncStorage.setItem(
      TIMETABLE_KEY,
      JSON.stringify(Array.isArray(classes) ? classes : []),
    );
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
  }
}

/** Saved bus stops for the Live SG Bus Timings sheet (sw253).
 * Defaults seed ONLY when the key was never written (stored
 * null); a stored list - including an empty one after the user
 * removed every stop - is always restored verbatim, so removed
 * defaults never resurrect. */
const DEFAULT_BUS_STOPS = [
  {
    code: '12099',
    label: 'Ngee Ann Poly',
    road: 'Clementi Rd',
    lat: 1.33246,
    lng: 103.77795,
  },
  {
    code: '12101',
    label: 'Opp Ngee Ann Poly',
    road: 'Clementi Rd',
    lat: 1.33131,
    lng: 103.77815,
  },
  {
    code: '42059',
    label: 'King Albert Park',
    road: 'Bt Timah Rd',
    lat: 1.33565,
    lng: 103.78345,
  },
  {
    code: '67009',
    label: 'Sengkang Int',
    road: 'Sengkang Sq',
    lat: 1.39165,
    lng: 103.89535,
  },
];

// sw277: Clementi Rd stops migrated to their exact road
// coordinates; previously seeded/saved approximations (both
// the originals and the sw276 values) snap to the new pair.
const MIGRATED_STOP_COORDS = {
  '12099': {
    lat: 1.33246,
    lng: 103.77795,
    from: [
      [1.33262, 103.77772],
      [1.33223, 103.77798],
      [1.33246, 103.77795],
      [1.33214, 103.77852],
      [1.33219, 103.77738],
      [1.3324, 103.7766],
    ],
  },
  '12101': {
    lat: 1.33131,
    lng: 103.77815,
    from: [
      [1.33165, 103.77828],
      [1.33155, 103.77822],
      [1.33131, 103.77815],
      [1.33262, 103.77836],
      [1.33258, 103.77712],
      [1.3326, 103.7759],
    ],
  },
};

function sanitizeBusStops(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const stops = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const code = String(item.code || '').trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const lat = Number(item.lat);
    const lng = Number(item.lng);
    let outLat = Number.isFinite(lat) ? lat : null;
    let outLng = Number.isFinite(lng) ? lng : null;
    const migrated = MIGRATED_STOP_COORDS[code];
    if (migrated && outLat != null && outLng != null) {
      for (const [fromLat, fromLng] of migrated.from) {
        if (
          Math.abs(outLat - fromLat) <= 5e-4 &&
          Math.abs(outLng - fromLng) <= 5e-4
        ) {
          outLat = migrated.lat;
          outLng = migrated.lng;
          break;
        }
      }
    }
    // sw294: 12099/12101 pin to exact surveyed coords - any
    // saved entry (incl. legacy swapped values) snaps to them.
    if (migrated) {
      outLat = migrated.lat;
      outLng = migrated.lng;
    }
    stops.push({
      code,
      label:
        String(item.label || '')
          .trim()
          .replace(/\s+Stn\.?$/i, '')
          .trim() || code,
      road: String(item.road || '').trim(),
      lat: outLat,
      lng: outLng,
    });
  }
  return stops;
}

export async function readSavedBusStops() {
  try {
    const raw = await AsyncStorage.getItem(BUS_STOPS_KEY);
    if (raw === null) {
      return DEFAULT_BUS_STOPS.map((stop) => ({ ...stop }));
    }
    if (!raw) return [];
    return sanitizeBusStops(JSON.parse(raw));
  } catch (e) {
    return [];
  }
}

export async function writeSavedBusStops(stops) {
  try {
    await AsyncStorage.setItem(
      BUS_STOPS_KEY,
      JSON.stringify(sanitizeBusStops(stops)),
    );
  } catch (e) {
    // Cache writes are best-effort; never let them break a mutation.
  }
}
