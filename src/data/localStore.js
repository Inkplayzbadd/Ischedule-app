import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_TODO_COLOR } from '../theme';

// Storage keys are versioned: v2 abandons everything stored under
// v1 (preview/test data included), so builds with this code start
// from clean defaults. readEmptyCategories seeds the single
// default 'To-do' container on a truly fresh install.
const KEY = '@ischedule/events/v2';
const TODO_KEY = '@ischedule/todos/v2';
const EMPTY_CATEGORY_KEY = '@ischedule/emptyCategories/v2';
const SETTINGS_KEY = '@ischedule/settings/v2';
const TODO_ORDER_KEY = '@ischedule/todoOrder/v2';
const TIME_PRESETS_KEY = '@ischedule/timePresets/v2';
const RECENT_COLORS_KEY = '@ischedule/recentColors/v2';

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

export async function clearLocalEvents() {
  try {
    await AsyncStorage.removeItem(KEY);
  } catch (e) {
    // ignore
  }
}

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

/**
 * User-customised quick-time presets for the event editor
 * ([{ label, start, end }] with start/end in minutes). Sanitised on
 * read; falls back to the caller's defaults when nothing valid is
 * stored. Stored presets that still match the previous defaults
 * exactly (never customised, just persisted by an earlier version)
 * migrate to the caller's current defaults; genuine edits stay.
 */
const PREVIOUS_TIME_PRESET_DEFAULTS = {
  Morning: { start: 540, end: 600 },
  Lunch: { start: 720, end: 780 },
  Evening: { start: 1080, end: 1140 },
};
export async function readTimePresets(fallback) {
  try {
    const raw = await AsyncStorage.getItem(TIME_PRESETS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return fallback;
    const clean = [];
    for (const item of parsed) {
      if (!item || typeof item.label !== 'string' || !item.label.trim()) continue;
      const start = Number(item.start);
      const end = Number(item.end);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      let s = Math.max(0, Math.min(1439, Math.round(start)));
      let e = Math.max(0, Math.min(1439, Math.round(end)));
      const label = item.label.trim();
      const previous = PREVIOUS_TIME_PRESET_DEFAULTS[label];
      const current = (fallback || []).find((f) => f.label === label);
      if (previous && current && s === previous.start && e === previous.end) {
        s = current.start;
        e = current.end;
      }
      clean.push({ label, start: s, end: e > s ? e : Math.min(1439, s + 30) });
    }
    return clean.length > 0 ? clean : fallback;
  } catch (e) {
    return fallback;
  }
}

export async function writeTimePresets(presets) {
  try {
    await AsyncStorage.setItem(TIME_PRESETS_KEY, JSON.stringify(presets || []));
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

export async function clearLocalTodos() {
  try {
    await AsyncStorage.removeItem(TODO_KEY);
  } catch (e) {
    // ignore
  }
}
