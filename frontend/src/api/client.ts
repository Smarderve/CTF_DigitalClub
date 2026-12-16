import type {
  AdminOverview,
  LoginResponse,
  MfaCompleteResponse,
  MfaEnrollResponse,
  RegisterRequest,
  Session,
  University,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "/api/v1";
const CSRF_COOKIE_NAME = "kiut_csrftoken";

export interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
    request_id?: string;
  };
}

export class ApiError extends Error {
  status: number;
  code: string;
  details: Record<string, unknown>;
  requestId?: string;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}, requestId?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

export function readCookie(name: string): string {
  if (typeof document === "undefined") return "";
  const parts = document.cookie ? document.cookie.split(";") : [];
  for (const part of parts) {
    const [rawKey, ...rawValue] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rawValue.join("="));
  }
  return "";
}

function isUnsafe(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS", "TRACE"].includes(method.toUpperCase());
}

async function rawRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  let body = options.body;
  if (body !== undefined && !(body instanceof FormData)) {
    if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
    if (typeof body !== "string") body = JSON.stringify(body);
  }
  if (isUnsafe(method)) {
    const token = readCookie(CSRF_COOKIE_NAME);
    if (token) headers.set("X-CSRFToken", token);
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      method,
      headers,
      body,
      credentials: "include",
    });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
  }

  if (response.status === 204) return undefined as T;

  let payload: unknown = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = (payload ?? {}) as ErrorEnvelope;
    const err = envelope.error;
    throw new ApiError(
      response.status,
      err?.code ?? "REQUEST_FAILED",
      err?.message ?? "The request could not be completed.",
      err?.details ?? {},
      err?.request_id,
    );
  }
  return payload as T;
}

async function request<T>(path: string, options: RequestInit = {}, allowCsrfRetry = true): Promise<T> {
  if (isUnsafe((options.method ?? "GET").toUpperCase()) && !readCookie(CSRF_COOKIE_NAME)) {
    try {
      await fetch(`${API_BASE}/auth/session/`, { credentials: "include" });
    } catch {
      throw new ApiError(0, "NETWORK_ERROR", "Cannot reach the server. Check your connection and try again.");
    }
  }
  try {
    return await rawRequest<T>(path, options);
  } catch (error) {
    if (
      allowCsrfRetry &&
      error instanceof ApiError &&
      error.code === "CSRF_FAILED"
    ) {
      // Refresh CSRF cookie once and retry a state-changing request.
      try {
        await fetch(`${API_BASE}/auth/session/`, { credentials: "include" });
      } catch {
        // fall through to rethrow original error
      }
      return rawRequest<T>(path, options);
    }
    throw error;
  }
}

export function fieldErrors(error: unknown): Record<string, string[]> {
  if (!(error instanceof ApiError)) return {};
  const details = error.details as { fields?: Record<string, string[] | string> };
  const raw = details.fields ?? {};
  const out: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    out[key] = Array.isArray(value) ? value.map(String) : [String(value)];
  }
  return out;
}

export const api = {
  getSession: () => request<Session>("/auth/session/"),
  getUniversities: () => request<{ results: University[] }>("/universities/"),
  register: (payload: RegisterRequest) =>
    request<{ id: number; email: string; full_name: string; account_category: string; account_status: string }>(
      "/auth/register/",
      { method: "POST", body: payload as unknown as BodyInit },
    ),
  login: (email: string, password: string) =>
    request<LoginResponse>("/auth/login/", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/auth/logout/", { method: "POST", body: JSON.stringify({}) }),
  mfaEnroll: (challengeToken: string) =>
    request<MfaEnrollResponse>("/auth/mfa/enroll/", {
      method: "POST",
      body: JSON.stringify({ challenge_token: challengeToken }),
    }),
  mfaEnrollConfirm: (challengeToken: string, code: string) =>
    request<MfaCompleteResponse>("/auth/mfa/enroll/confirm/", {
      method: "POST",
      body: JSON.stringify({ challenge_token: challengeToken, code }),
    }),
  mfaVerify: (challengeToken: string, code: string) =>
    request<MfaCompleteResponse>("/auth/mfa/verify/", {
      method: "POST",
      body: JSON.stringify({ challenge_token: challengeToken, code }),
    }),
  mfaVerifyRecovery: (challengeToken: string, recoveryCode: string) =>
    request<MfaCompleteResponse>("/auth/mfa/verify/", {
      method: "POST",
      body: JSON.stringify({ challenge_token: challengeToken, recovery_code: recoveryCode }),
    }),
  changePassword: (currentPassword: string, newPassword: string, newPasswordConfirm: string) =>
    request<void>("/auth/password/change/", {
      method: "POST",
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirm: newPasswordConfirm,
      }),
    }),
  getAdminOverview: () => request<AdminOverview>("/admin/overview/"),
};
