import { isSupabaseConfigured, supabase, TABLE } from '../supabase/client';
import { readLocalEvents, writeLocalEvents } from './localStore';
import { DEFAULT_EVENT_COLOR, isValidColorValue } from '../theme';
import {
  minutesToTime,
  timeToMinutes,
  toISODate,
  todayISO,
} from '../utils/date';

/** Which backend the app is currently talking to. */
export function activeBackend() {
  return isSupabaseConfigured ? 'supabase' : 'local';
}

/* In-memory cache: repeat reads within the TTL make zero database calls,
   and concurrent reads share one in-flight request. Mutations update the
   cache in place after the server confirms, so nothing refetches. */
const CACHE_TTL_MS = 60_000;
let memoryCache = null; // { events, fetchedAt }
let listInFlight = null;

function rememberEvents(events) {
  memoryCache = { events: [...events], fetchedAt: Date.now() };
}

function upsertMemoryEvent(event) {
  if (!memoryCache) return;
  const index = memoryCache.events.findIndex(
    (e) => String(e.id) === String(event.id),
  );
  if (index >= 0) memoryCache.events[index] = event;
  else memoryCache.events.push(event);
  memoryCache.fetchedAt = Date.now();
}

function removeMemoryEvent(id) {
  if (!memoryCache) return;
  memoryCache.events = memoryCache.events.filter(
    (e) => String(e.id) !== String(id),
  );
  memoryCache.fetchedAt = Date.now();
}

/* ------------------------------------------------------------------ *
 * Row <-> app model mapping
 * ------------------------------------------------------------------ */

function normalizeTime(value) {
  return minutesToTime(timeToMinutes(value));
}

function normalizeDate(value) {
  if (value == null) return todayISO();
  const match = String(value).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) {
    const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return toISODate(new Date(y, m - 1, d));
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? todayISO() : toISODate(parsed);
}

function rowToEvent(row) {
  return {
    id: String(row.id),
    title: row.title ?? '',
    date: normalizeDate(row.date),
    start: normalizeTime(row.start_time ?? row.start),
    end: normalizeTime(row.end_time ?? row.end),
    color: row.color || DEFAULT_EVENT_COLOR,
    notes: row.notes || '',
    groupId: row.group_id || undefined,
    createdAt: row.created_at || null,
  };
}

function eventToRow(event) {
  return {
    title: event.title,
    date: event.date,
    start_time: event.start,
    end_time: event.end,
    color: event.color,
    notes: event.notes || '',
  };
}

/** Coerce arbitrary input into a clean, valid event payload. */
export function sanitizeEvent(input) {
  const start = timeToMinutes(input.startMin ?? input.start);
  let end = timeToMinutes(input.endMin ?? input.end);
  if (end <= start) end = start + 30;

  const color = isValidColorValue(input.color) ? input.color : DEFAULT_EVENT_COLOR;

  return {
    title: String(input.title || '').trim(),
    date: normalizeDate(input.date),
    start: minutesToTime(start),
    end: minutesToTime(end),
    color,
    notes: String(input.notes || '').trim(),
    // Copies of one multi-date event share a groupId so deleting any
    // copy can delete them all. Omitted for ordinary single events.
    ...(input.groupId ? { groupId: String(input.groupId) } : {}),
  };
}

/* ------------------------------------------------------------------ *
 * Reads
 * ------------------------------------------------------------------ */

/**
 * Fetch every event.
 * @returns {{events: Array, source: 'supabase'|'cache'|'local', error?: object}}
 */
async function fetchEventsFromBackend() {
  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from(TABLE)
      .select('*')
      .order('date', { ascending: true })
      .order('start_time', { ascending: true });

    if (!error && Array.isArray(data)) {
      const events = data.map(rowToEvent);
      await writeLocalEvents(events); // offline cache
      return { events, source: 'supabase' };
    }

    const cached = await readLocalEvents();
    return { events: cached, source: 'cache', error };
  }

  return { events: await readLocalEvents(), source: 'local' };
}

/**
 * Fetch every event — from the in-memory cache when fresh, otherwise one
 * backend query (shared between concurrent callers).
 * Pass { force: true } for an explicit refresh (pull-to-refresh / Sync).
 */
export async function listEvents(options = {}) {
  const force = Boolean(options && options.force);
  if (
    !force &&
    memoryCache &&
    Date.now() - memoryCache.fetchedAt < CACHE_TTL_MS
  ) {
    return { events: memoryCache.events, source: 'cache' };
  }
  if (listInFlight) return listInFlight;
  listInFlight = (async () => {
    const result = await fetchEventsFromBackend();
    rememberEvents(result.events);
    return result;
  })();
  try {
    return await listInFlight;
  } finally {
    listInFlight = null;
  }
}

/* ------------------------------------------------------------------ *
 * Writes
 * ------------------------------------------------------------------ */

/** Keeps the on-device cache in step with successful Supabase writes. */
async function cacheUpsert(event) {
  const all = await readLocalEvents();
  const index = all.findIndex((e) => String(e.id) === String(event.id));
  if (index >= 0) {
    all[index] = event;
  } else {
    all.push(event);
  }
  await writeLocalEvents(all);
  upsertMemoryEvent(event);
}

async function cacheRemove(id) {
  const all = await readLocalEvents();
  await writeLocalEvents(all.filter((e) => String(e.id) !== String(id)));
  removeMemoryEvent(id);
}

async function cacheRemoveMany(ids) {
  const set = new Set(ids.map(String));
  const all = await readLocalEvents();
  await writeLocalEvents(all.filter((e) => !set.has(String(e.id))));
  ids.forEach(removeMemoryEvent);
}

export async function createEvent(input) {
  const clean = sanitizeEvent(input);

  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from(TABLE)
      .insert([eventToRow(clean)])
      .select()
      .single();
    if (error) throw error;
    const created = {
      ...rowToEvent(data),
      ...(clean.groupId ? { groupId: clean.groupId } : {}),
    };
    await cacheUpsert(created);
    return created;
  }

  const all = await readLocalEvents();
  const event = {
    ...clean,
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  all.push(event);
  await writeLocalEvents(all);
  upsertMemoryEvent(event);
  return event;
}

export async function updateEvent(input) {
  const clean = sanitizeEvent(input);
  const id = input.id;

  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from(TABLE)
      .update(eventToRow(clean))
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    const updated = {
      ...rowToEvent(data),
      ...(clean.groupId ? { groupId: clean.groupId } : {}),
    };
    await cacheUpsert(updated);
    return updated;
  }

  const all = await readLocalEvents();
  const index = all.findIndex((e) => e.id === id);
  const updated = { ...all[index], ...clean, id, createdAt: all[index]?.createdAt || null };
  if (index >= 0) {
    const next = [...all];
    next[index] = updated;
    await writeLocalEvents(next);
  }
  upsertMemoryEvent(updated);
  return updated;
}

export async function deleteEvent(id) {
  if (isSupabaseConfigured) {
    const { error } = await supabase.from(TABLE).delete().eq('id', id);
    if (error) throw error;
    await cacheRemove(id);
    return;
  }

  const all = await readLocalEvents();
  await writeLocalEvents(all.filter((e) => e.id !== id));
  removeMemoryEvent(id);
}

/** Delete several events at once (all copies of a grouped event). */
export async function deleteEvents(ids) {
  const unique = [...new Set((ids || []).map(String))];
  if (!unique.length) return;

  if (isSupabaseConfigured) {
    const { error } = await supabase.from(TABLE).delete().in('id', unique);
    if (error) throw error;
    await cacheRemoveMany(unique);
    return;
  }

  const all = await readLocalEvents();
  await writeLocalEvents(all.filter((e) => !unique.includes(String(e.id))));
  unique.forEach(removeMemoryEvent);
}

/* ------------------------------------------------------------------ *
 * Error reporting
 * ------------------------------------------------------------------ */

/** Turns a Supabase/Postgres error into something a human can act on. */
export function describeError(error) {
  const message = error?.message || String(error || 'Something went wrong.');
  if (/does not exist/i.test(message)) {
    return 'The events table is missing. Run supabase/migrations/0001_create_events.sql in your Supabase SQL editor.';
  }
  if (/row-level security|permission denied|42501/i.test(message)) {
    return 'Supabase rejected the request — check the RLS policies on the events table.';
  }
  if (/fetch|network|failed to fetch/i.test(message)) {
    return 'Could not reach Supabase. Showing your saved events.';
  }
  return message;
}
