import type { PublicUser } from "@lared/shared";

const API_BASE = import.meta.env.VITE_API_URL ?? "";
const TOKEN_KEY = "lared.session";

export type ApiError = Error & { status?: number; details?: unknown };

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (!(init.body instanceof FormData) && init.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => ({})) as {
    message?: string;
    errors?: unknown;
  };
  if (!response.ok) {
    const error = new Error(payload.message ?? "No se pudo completar la solicitud.") as ApiError;
    error.status = response.status;
    error.details = payload.errors;
    throw error;
  }
  return payload as T;
}

export type Session = { token: string; user: PublicUser };

export async function login(username: string, password: string) {
  return api<Session>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
}

export async function loginPin(pin: string) {
  return api<Session>("/api/auth/login-pin", {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
}
