import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import Constants from 'expo-constants';

/**
 * Supabase credentials can come from either:
 *   1. EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY in `.env`, or
 *   2. `expo.extra` in app.json.
 *
 * The anon key is designed to be public in client apps. When neither source is
 * configured, the repository falls back to on-device storage so the schedule
 * still works before a Supabase project has been created.
 */
const extra = (Constants?.expoConfig && Constants.expoConfig.extra) || {};

const supabaseUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl || '';
const supabaseAnonKey =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra.supabaseAnonKey || '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    /^https?:\/\/.+/.test(supabaseUrl) &&
    supabaseAnonKey.length > 20,
);

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        // No auth flow in this app, so no session needs to be persisted.
        storage: AsyncStorage,
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    })
  : null;

export const TABLE = 'events';
export const TODO_TABLE = 'todos';
