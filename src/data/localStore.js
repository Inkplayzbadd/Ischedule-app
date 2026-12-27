import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = '@ischedule/events/v1';
const TODO_KEY = '@ischedule/todos/v1';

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

export async function clearLocalTodos() {
  try {
    await AsyncStorage.removeItem(TODO_KEY);
  } catch (e) {
    // ignore
  }
}
