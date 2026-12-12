/**
 * Client-side session helpers.
 *
 * Security model
 * --------------
 * * The **access token** is short lived (60 minutes) and lives *only* in
 *   JavaScript memory (this module's private variable + React state).  It is
 *   never written to `localStorage`, `sessionStorage` or a cookie, so an XSS
 *   payload cannot read it out of persistent storage.
 * * The **refresh token** is an `httpOnly` cookie set by the API.  Page
 *   scripts cannot read it at all; the browser sends it automatically to
 *   `/api/auth/*` when we pass `credentials: 'include'`.
 * * The OAuth hand-off uses a short lived, single use code that is exchanged
 *   over POST.  No JWT ever travels in a URL.
 */

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

export interface SessionUser {
  id: string;
  email: string;
  created_at?: string;
  access_token?: string;
  token_type?: string;
  is_admin?: boolean;
  role?: string;
}

/**
 * In-memory access token. Deliberately *not* persisted anywhere: closing the
 * tab ends the access token, and the httpOnly refresh cookie is used to mint
 * a new one on the next visit.
 */
let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function clearAccessToken(): void {
  accessToken = null;
}

/**
 * Exchange the httpOnly refresh cookie for a fresh access token.
 * Returns `null` when there is no valid session.
 */
export async function refreshSession(): Promise<SessionUser | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    });
    if (!res.ok) {
      clearAccessToken();
      return null;
    }
    const data = (await res.json()) as SessionUser;
    setAccessToken(data.access_token ?? null);
    return data;
  } catch {
    clearAccessToken();
    return null;
  }
}

/**
 * Exchange the single use OAuth code (delivered as `?code=`) for a session.
 */
export async function exchangeOAuthCode(code: string): Promise<SessionUser | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/oauth/exchange`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (!res.ok) {
      return null;
    }
    const data = (await res.json()) as SessionUser;
    setAccessToken(data.access_token ?? null);
    return data;
  } catch {
    return null;
  }
}

/** Revoke the server side refresh session and drop the in-memory token. */
export async function signOutSession(): Promise<void> {
  try {
    await fetch(`${API_BASE_URL}/api/auth/logout`, {
      method: 'POST',
      credentials: 'include',
    });
  } catch {
    // A failed network call must not block the local sign out.
  } finally {
    clearAccessToken();
  }
}

/**
 * `fetch` wrapper that always sends credentials and transparently refreshes
 * an expired access token (one retry).
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const requestInit: RequestInit = {
    ...init,
    credentials: init.credentials ?? 'include',
  };

  const res = await fetch(input, requestInit);

  if (res.status !== 401) {
    return res;
  }

  const refreshed = await refreshSession();
  if (!refreshed?.access_token) {
    return res;
  }

  const headers = new Headers(requestInit.headers || {});
  headers.set('Authorization', `Bearer ${refreshed.access_token}`);
  return fetch(input, { ...requestInit, headers });
}

/** Strip the OAuth code from the address bar so it cannot be replayed. */
export function clearOAuthCodeFromUrl(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code')) return;
  url.searchParams.delete('code');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}
