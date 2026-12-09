/**
 * Supabase Auth singleton client, Remember Me persistence helpers,
 * and deduplicated JWT access-token refresh coordinator.
 */
// Supabase client factory and TypeScript client handle
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public Supabase project URL and anonymous key injected via Vite build env
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

// Browser storage keys coordinating Remember Me persistence and ephemeral tab checks
const AUTH_STORAGE_KEY = 'eurobangla-supabase-auth';
const REMEMBER_ME_KEY = 'eurobangla-remember-me';
const SESSION_ALIVE_KEY = 'eurobangla-session-alive';

// Flag indicating whether both Supabase client credentials are configured
export const isSupabaseConfigured: boolean = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

// User-facing diagnostic shown on login if Supabase env vars are missing
export const supabaseConfigError: string | null = isSupabaseConfigured
  ? null
  : 'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.';

// Shared Supabase Auth browser client with persistent auto-refreshing sessions
export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: AUTH_STORAGE_KEY
      }
    })
  : null;

// Deduplicates concurrent refreshSession() calls triggered by parallel API requests.
let inFlightRefreshPromise: Promise<string | null> | null = null;

/** Persist the user's "Remember Me" choice in localStorage and mark the current tab alive. */
export function setRememberMePreference(rememberMe: boolean): void {
  try {
    localStorage.setItem(REMEMBER_ME_KEY, rememberMe ? 'true' : 'false');
    sessionStorage.setItem(SESSION_ALIVE_KEY, '1');
  } catch {
    // Ignore storage restrictions
  }
}

/** Clear both Remember Me and active-tab session markers on sign-out or 401 expiry. */
export function clearRememberMePreference(): void {
  try {
    localStorage.removeItem(REMEMBER_ME_KEY);
    sessionStorage.removeItem(SESSION_ALIVE_KEY);
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Determine on boot whether an un-remembered session came from a newly opened browser session
 * (sessionStorage cleared) and therefore should be signed out automatically.
 */
export function shouldClearEphemeralSessionOnBoot(): boolean {
  try {
    const rememberFlag = localStorage.getItem(REMEMBER_ME_KEY);
    const sessionAlive = sessionStorage.getItem(SESSION_ALIVE_KEY);
    if (rememberFlag === 'false' && sessionAlive !== '1') {
      return true;
    }
    if (rememberFlag === 'false' && sessionAlive === '1') {
      return false;
    }
  } catch {
    // Ignore storage restrictions
  }
  return false;
}

/** Flag the current browser tab so page reloads retain an un-remembered login session. */
export function markBrowserSessionAlive(): void {
  try {
    sessionStorage.setItem(SESSION_ALIVE_KEY, '1');
  } catch {
    // Ignore storage restrictions
  }
}

/**
 * Return a valid Supabase access JWT, transparently refreshing via a shared promise
 * when forced or within 60 seconds of expiry.
 */
export async function getSupabaseAccessToken(forceRefresh = false): Promise<string | null> {
  if (!supabase) return null;

  try {
    // Read current cached Supabase session
    const {
      data: { session },
      error
    } = await supabase.auth.getSession();

    if (error && !forceRefresh) {
      return null;
    }

    // Proactively refresh JWT when explicitly requested or within 60 seconds of expiry
    const nowMs = Date.now();
    const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
    const isTokenExpired = expiresAtMs > 0 && expiresAtMs <= nowMs;
    const needsRefresh =
      forceRefresh || (Boolean(session?.refresh_token) && expiresAtMs > 0 && expiresAtMs - nowMs <= 60_000);

    if (!needsRefresh) {
      return !isTokenExpired ? (session?.access_token ?? null) : null;
    }

    // Coalesce concurrent refresh calls into one single network request
    if (!inFlightRefreshPromise) {
      inFlightRefreshPromise = supabase.auth
        .refreshSession()
        .then(async ({ data, error: refreshError }) => {
          if (data.session?.access_token) {
            return data.session.access_token;
          }
          if (refreshError) {
            // Re-read storage in case Supabase invalidated and cleared the local session
            const { data: latestData } = await supabase.auth.getSession();
            const latest = latestData.session;
            const latestExpMs = latest?.expires_at ? latest.expires_at * 1000 : 0;
            if (latest?.access_token && (!latestExpMs || latestExpMs > Date.now())) {
              return latest.access_token;
            }
            return null;
          }
          return null;
        })
        .catch(() => null)
        .finally(() => {
          inFlightRefreshPromise = null;
        });
    }

    return await inFlightRefreshPromise;
  } catch {
    return null;
  }
}
