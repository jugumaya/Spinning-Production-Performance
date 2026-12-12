/**
 * Centralized REST API client for communicating with the FastAPI backend.
 * Injects fresh Supabase Auth Bearer JWTs and retries once after silent token refresh on HTTP 401.
 */
// Import Supabase token accessor (avoids duplicate session state)
import { getSupabaseAccessToken } from './supabaseClient.ts';

// Local FastAPI fallback used only during `vite dev` when VITE_API_BASE_URL is unset
const DEFAULT_LOCAL_API_BASE_URL = 'http://127.0.0.1:8000';

// Use VITE_API_BASE_URL when provided, local FastAPI during Vite dev, or same-origin relative routes in prod.
export const API_BASE_URL: string = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? DEFAULT_LOCAL_API_BASE_URL : '')
)
  .trim()
  .replace(/\/+$/, '');

/** Retrieve the active Supabase JWT, optionally forcing a refresh. */
export async function getAccessToken(forceRefresh = false): Promise<string | null> {
  return getSupabaseAccessToken(forceRefresh);
}

/** Resolve relative API paths against API_BASE_URL while leaving full HTTP(S) URLs intact. */
export function apiUrl(path: string): string {
  // Return absolute external URLs untouched
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  if (!API_BASE_URL) {
    return normalizedPath;
  }
  return `${API_BASE_URL}${normalizedPath}`;
}

/**
 * Wrapper around fetch() that attaches the Supabase Bearer token and retries once
 * with a refreshed token if the backend responds with HTTP 401 Unauthorized.
 */

//This file handles communication between the frontend and backend through REST APIs. The main function is apiFetch().

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  // Respect caller-provided Authorization headers (used during login token verification)
  const hasExplicitAuth = headers.has('Authorization');
  let usedToken: string | null = null;

  if (!hasExplicitAuth) {
    usedToken = await getAccessToken();
    if (usedToken) {
      headers.set('Authorization', `Bearer ${usedToken}`);
    }
  }

  // Execute initial HTTP request
  const targetUrl = apiUrl(path);
  let response = await fetch(targetUrl, {
    ...init,
    headers
  });

  // Refresh token and replay non-streaming requests once on 401 expiry.
  if (
    response.status === 401 &&
    !hasExplicitAuth &&
    usedToken &&
    !(typeof ReadableStream !== 'undefined' && init.body instanceof ReadableStream)
  ) {
    const refreshedToken = await getAccessToken(true);
    if (refreshedToken && refreshedToken !== usedToken) {
      const retryHeaders = new Headers(init.headers);
      retryHeaders.set('Authorization', `Bearer ${refreshedToken}`);
      response = await fetch(targetUrl, {
        ...init,
        headers: retryHeaders
      });
    }
  }

  return response;
}
