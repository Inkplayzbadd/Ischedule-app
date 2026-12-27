import { isSupabaseConfigured, supabase, TODO_TABLE } from '../supabase/client';
import { readLocalTodos, writeLocalTodos } from './localStore';
import { DEFAULT_TODO_COLOR, EVENT_COLORS, isValidColorValue } from '../theme';

export function activeTodoBackend() {
  return isSupabaseConfigured ? 'supabase' : 'local';
}

/* In-memory cache: repeat reads within the TTL make zero database calls,
   and concurrent reads share one in-flight request. Mutations update the
   cache in place after the server confirms, so nothing refetches. */
const CACHE_TTL_MS = 60_000;
let memoryCache = null; // { todos, fetchedAt }
let listInFlight = null;

function rememberTodos(todos) {
  memoryCache = { todos: [...todos], fetchedAt: Date.now() };
}

function upsertMemoryTodo(todo) {
  if (!memoryCache) return;
  const index = memoryCache.todos.findIndex(
    (t) => String(t.id) === String(todo.id),
  );
  if (index >= 0) memoryCache.todos[index] = todo;
  else memoryCache.todos.push(todo);
  memoryCache.fetchedAt = Date.now();
}

function removeMemoryTodo(id) {
  if (!memoryCache) return;
  memoryCache.todos = memoryCache.todos.filter(
    (t) => String(t.id) !== String(id),
  );
  memoryCache.fetchedAt = Date.now();
}

export function normalizeCategory(value) {
  const clean = String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean || 'To-do LIST';
}

export function categoryKey(value) {
  return normalizeCategory(value).toUpperCase();
}

function colorForCategory(category) {
  const key = categoryKey(category);
  let hash = 0;
  for (let i = 0; i < key.length; i += 1) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return EVENT_COLORS[hash % EVENT_COLORS.length].key;
}

function rowToTodo(row) {
  const category = normalizeCategory(row.category);
  return {
    id: String(row.id),
    title: row.title ?? '',
    category,
    color: row.color || colorForCategory(category),
    completed: Boolean(row.completed),
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || row.created_at || null,
  };
}

function todoToRow(todo) {
  return {
    title: todo.title,
    category: todo.category,
    color: todo.color,
    completed: Boolean(todo.completed),
  };
}

/** Coerce arbitrary input into a clean, valid todo payload. */
export function sanitizeTodo(input) {
  const category = normalizeCategory(input.category);
  const validColor = isValidColorValue(input.color);

  return {
    title: String(input.title || '').trim(),
    category,
    color: validColor ? input.color : colorForCategory(category),
    completed: Boolean(input.completed),
  };
}

async function cacheUpsert(todo) {
  const all = await readLocalTodos();
  const index = all.findIndex((t) => String(t.id) === String(todo.id));
  if (index >= 0) {
    all[index] = todo;
  } else {
    all.push(todo);
  }
  await writeLocalTodos(all);
  upsertMemoryTodo(todo);
}

async function cacheRemove(id) {
  const all = await readLocalTodos();
  await writeLocalTodos(all.filter((t) => String(t.id) !== String(id)));
  removeMemoryTodo(id);
}

async function fetchTodosFromBackend() {
  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from(TODO_TABLE)
      .select('*')
      .order('created_at', { ascending: true });

    if (!error && Array.isArray(data)) {
      const todos = data.map(rowToTodo);
      await writeLocalTodos(todos);
      return { todos, source: 'supabase' };
    }

    return { todos: await readLocalTodos(), source: 'cache', error };
  }

  return { todos: await readLocalTodos(), source: 'local' };
}

/**
 * Fetch every todo — from the in-memory cache when fresh, otherwise one
 * backend query (shared between concurrent callers).
 * Pass { force: true } for an explicit refresh (pull-to-refresh / Sync).
 */
export async function listTodos(options = {}) {
  const force = Boolean(options && options.force);
  if (
    !force &&
    memoryCache &&
    Date.now() - memoryCache.fetchedAt < CACHE_TTL_MS
  ) {
    return { todos: memoryCache.todos, source: 'cache' };
  }
  if (listInFlight) return listInFlight;
  listInFlight = (async () => {
    const result = await fetchTodosFromBackend();
    rememberTodos(result.todos);
    return result;
  })();
  try {
    return await listInFlight;
  } finally {
    listInFlight = null;
  }
}

export async function createTodo(input) {
  const clean = sanitizeTodo(input);

  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from(TODO_TABLE)
      .insert([todoToRow(clean)])
      .select()
      .single();
    if (error) throw error;
    const created = rowToTodo(data);
    await cacheUpsert(created);
    return created;
  }

  const all = await readLocalTodos();
  const now = new Date().toISOString();
  const todo = {
    ...clean,
    id: `local-todo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: now,
    updatedAt: now,
  };
  all.push(todo);
  await writeLocalTodos(all);
  upsertMemoryTodo(todo);
  return todo;
}

export async function updateTodo(input) {
  const clean = sanitizeTodo(input);
  const id = input.id;

  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from(TODO_TABLE)
      .update(todoToRow(clean))
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    const updated = rowToTodo(data);
    await cacheUpsert(updated);
    return updated;
  }

  const all = await readLocalTodos();
  const index = all.findIndex((t) => t.id === id);
  const previous = index >= 0 ? all[index] : {};
  const updated = {
    ...previous,
    ...clean,
    id,
    createdAt: previous.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  if (index >= 0) {
    const next = [...all];
    next[index] = updated;
    await writeLocalTodos(next);
  }
  upsertMemoryTodo(updated);
  return updated;
}

export async function setTodoCompleted(todo, completed) {
  return updateTodo({ ...todo, completed });
}

export async function deleteTodo(id) {
  if (isSupabaseConfigured) {
    const { error } = await supabase.from(TODO_TABLE).delete().eq('id', id);
    if (error) throw error;
    await cacheRemove(id);
    return;
  }

  const all = await readLocalTodos();
  await writeLocalTodos(all.filter((t) => String(t.id) !== String(id)));
  removeMemoryTodo(id);
}

export function describeTodoError(error) {
  const message = error?.message || String(error || 'Something went wrong.');
  if (/does not exist/i.test(message)) {
    return 'The todos table is missing. Run supabase/migrations/0002_create_todos.sql in your Supabase SQL editor.';
  }
  if (/row-level security|permission denied|42501/i.test(message)) {
    return 'Supabase rejected the task request — check the RLS policies on the todos table.';
  }
  if (/fetch|network|failed to fetch/i.test(message)) {
    return 'Could not reach Supabase. Showing your saved tasks.';
  }
  return message;
}

export { DEFAULT_TODO_COLOR };
