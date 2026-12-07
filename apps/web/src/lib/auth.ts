import { useSyncExternalStore } from "react";
import {
  CSRF_HEADER,
  authResponseSchema,
  publicUserSchema,
  type AuthResponse,
  type LoginInput,
  type PublicUser,
  type RegisterInput,
  type UpdateProfileInput,
} from "@cowrite/shared";
import { API_URL } from "./config";
import { clearOfflineCopies } from "./offline";

export type AuthState =
  | { status: "loading"; user: null }
  | { status: "signedOut"; user: null }
  | { status: "signedIn"; user: PublicUser };

/**
 * The access token lives only in memory (never localStorage), so a script
 * injected into the page cannot read a long-lived credential. The refresh
 * token is an httpOnly cookie the browser sends to /api/auth only.
 */
let state: AuthState = { status: "loading", user: null };
let accessToken: string | null = null;
let expiresAt = 0;
let refreshTimer: ReturnType<typeof setTimeout> | undefined;
let refreshing: Promise<boolean> | null = null;

const listeners = new Set<() => void>();
const tokenListeners = new Set<(token: string) => void>();

function setState(next: AuthState) {
  state = next;
  listeners.forEach((l) => l());
}

export function useAuth(): AuthState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
  );
}

export const getAccessToken = () => accessToken;

/** Called whenever a fresh access token is issued (the WebSocket uses it to reconnect). */
export function onTokenChange(cb: (token: string) => void): () => void {
  tokenListeners.add(cb);
  return () => tokenListeners.delete(cb);
}

export class AuthError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Machine-readable reason from the server, e.g. "no_account", "wrong_password". */
    readonly code?: string,
  ) {
    super(message);
  }
}

function applySession(res: AuthResponse) {
  accessToken = res.accessToken;
  expiresAt = Date.now() + res.expiresIn * 1000;
  setState({ status: "signedIn", user: res.user });
  tokenListeners.forEach((l) => l(res.accessToken));
  // Refresh quietly at ~80% of the token's life.
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => void refreshSession(), Math.max(10_000, res.expiresIn * 800));
}

function clearSession() {
  accessToken = null;
  expiresAt = 0;
  clearTimeout(refreshTimer);
  setState({ status: "signedOut", user: null });
}

async function postAuth(path: string, body?: unknown): Promise<Response> {
  return fetch(`${API_URL}/api/auth/${path}`, {
    method: "POST",
    credentials: "include",
    // No content-type without a body: Fastify rejects an empty JSON body.
    headers: body === undefined ? { [CSRF_HEADER]: "1" } : { "content-type": "application/json", [CSRF_HEADER]: "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function readError(res: Response): Promise<AuthError> {
  try {
    const body = await res.json();
    return new AuthError(body.message ?? "Something went wrong", res.status, body.error);
  } catch {
    return new AuthError("Something went wrong", res.status);
  }
}

/** Uses the refresh cookie to get a new access token. Only one refresh runs at a time. */
export function refreshSession(): Promise<boolean> {
  refreshing ??= withRefreshLock(async () => {
    try {
      const res = await postAuth("refresh");
      if (!res.ok) {
        clearSession();
        return false;
      }
      applySession(authResponseSchema.parse(await res.json()));
      return true;
    } catch {
      // Network error: keep the current state, try again later.
      if (state.status === "loading") clearSession();
      return false;
    } finally {
      refreshing = null;
    }
  });
  return refreshing;
}

/**
 * Only one tab refreshes at a time (Web Locks API). The next tab then sends the
 * newly rotated cookie instead of the old one. The server also tolerates a
 * short overlap, for browsers without Web Locks.
 */
function withRefreshLock(fn: () => Promise<boolean>): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.locks?.request) {
    // .then unwraps the inner promise the lock callback returns.
    return navigator.locks.request("cowrite-refresh", () => fn()).then((ok) => ok);
  }
  return fn();
}

/** Refresh if the token is missing or about to expire (e.g. after the laptop slept). */
export async function ensureFreshToken(): Promise<string | null> {
  if (!accessToken || Date.now() > expiresAt - 60_000) await refreshSession();
  return accessToken;
}

export async function login(input: LoginInput) {
  const res = await postAuth("login", input);
  if (!res.ok) throw await readError(res);
  applySession(authResponseSchema.parse(await res.json()));
}

export async function register(input: RegisterInput) {
  const res = await postAuth("register", input);
  if (!res.ok) throw await readError(res);
  applySession(authResponseSchema.parse(await res.json()));
}

export async function logout() {
  try {
    await postAuth("logout");
  } finally {
    // Remove documents cached for offline use on this device.
    await clearOfflineCopies();
    clearSession();
  }
}

export async function updateProfile(input: UpdateProfileInput): Promise<PublicUser> {
  const token = await ensureFreshToken();
  const res = await fetch(`${API_URL}/api/auth/me`, {
    method: "PATCH",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(input),
  });
  if (!res.ok) throw await readError(res);
  const user = publicUserSchema.parse(await res.json());
  setState({ status: "signedIn", user });
  return user;
}

// Coming back to the tab after a long time: make sure the token is still valid.
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && state.status === "signedIn") void ensureFreshToken();
});
