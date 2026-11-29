/**
 * Supabase Auth singleton client, Remember Me persistence helpers,
 * and deduplicated JWT access-token refresh coordinator.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const AUTH_STORAGE_KEY = 'eurobangla-supabase-auth';
const REMEMBER_ME_KEY = 'eurobangla-remember-me';
const SESSION_ALIVE_KEY = 'eurobangla-session-alive';

export const isSupabaseConfigured: boolean = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

export const supabaseConfigError: string | null = isSupabaseConfigured
  ? null
  : 'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.';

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
    const {
      data: { session },
      error
    } = await supabase.auth.getSession();

    if (error && !forceRefresh) {
      return null;
    }

    const nowMs = Date.now();
    const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
    const needsRefresh =
      forceRefresh || (Boolean(session?.refresh_token) && expiresAtMs > 0 && expiresAtMs - nowMs <= 60_000);

    if (!needsRefresh) {
      return session?.access_token ?? null;
    }

    if (!inFlightRefreshPromise) {
      inFlightRefreshPromise = supabase.auth
        .refreshSession()
        .then(({ data, error: refreshError }) => {
          if (refreshError) {
            return session?.access_token ?? null;
          }
          return data.session?.access_token ?? session?.access_token ?? null;
        })
        .catch(() => session?.access_token ?? null)
        .finally(() => {
          inFlightRefreshPromise = null;
        });
    }

    return await inFlightRefreshPromise;
  } catch {
    return null;
  }
}
