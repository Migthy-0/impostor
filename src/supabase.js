import { createClient } from '@supabase/supabase-js';
import { APP_PROTO } from './version.js';

const url = import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error('Missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (.env)');
}

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true },
  // Every request says which protocol this page speaks; see migration 0014.
  global: { headers: { 'x-app-proto': APP_PROTO } },
});

/**
 * A channel with a fresh topic on every call. supabase.channel(name) returns the
 * existing instance while it is still registered, and unsubscribe() never
 * unregisters it, so re-subscribing by name reuses a closed channel and adding
 * postgres_changes callbacks then throws. Use this for every screen channel.
 */
export function freshChannel(name) {
  return supabase.channel(`${name}:${Math.random().toString(36).slice(2, 8)}`);
}

/**
 * Ensure this device has an anonymous identity so RLS can bind each player
 * to their own hand (their word). Returns the auth user id used as player id.
 */
export async function ensurePlayerIdentity() {
  const { data: { user } } = await supabase.auth.getUser();
  if (user) return user.id;
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  return data.user.id;
}

export function getPlayerId() {
  // Sync read after ensurePlayerIdentity(); fallback to stored id.
  return supabase.auth.getUserIdentity?.() ?? null;
}
