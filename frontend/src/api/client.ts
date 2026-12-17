import type {
  AdminEvent,
  DashboardData,
  EventRegistrationOptions,
  PublicCompetition,
  UsernameAvailability,
  AdminOverview,
  AdminRegistrationDetail,
  AdminRegistrationListResponse,
  AdminUniversity,
  Allocation,
  EventAvailability,
  EventPublic,
  EventStatistics,
  EventWritePayload,
  LoginResponse,
  MfaCompleteResponse,
  MfaEnrollResponse,
  NotificationItem,
  NotificationListResponse,
  ParticipantRegistration,
  RegisterRequest,
  Session,
  University,
  UniversityStatistics,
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
  register: (payload: RegisterRequest) => {
    const form = new FormData();
    form.append("event", payload.event);
    form.append("audience", payload.audience);
    form.append("full_name", payload.full_name);
    form.append("username", payload.username);
    form.append("email", payload.email);
    form.append("password", payload.password);
    form.append("password_confirm", payload.password_confirm);
    form.append("university", String(payload.university));
    form.append("registration_number", payload.registration_number);
    form.append("consent", payload.consent ? "true" : "false");
    form.append("college_id_image", payload.college_id_image);
    return request<{
      id: number;
      username: string;
      email: string;
      full_name: string;
      account_category: string;
      account_status: string;
      application: ParticipantRegistration;
      message: string;
    }>("/auth/register/", { method: "POST", body: form });
  },
  checkUsername: (username: string) =>
    request<UsernameAvailability>(`/auth/username-available/?username=${encodeURIComponent(username)}`),
  login: (identifier: string, password: string) =>
    request<LoginResponse>("/auth/login/", { method: "POST", body: JSON.stringify({ identifier, password }) }),
  updatePreferences: (publicListingOptOut: boolean) =>
    request<{ public_listing_opt_out: boolean }>("/auth/preferences/", {
      method: "PATCH",
      body: JSON.stringify({ public_listing_opt_out: publicListingOptOut }),
    }),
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

  // Events (public and participant)
  getEvents: () => request<{ results: EventPublic[] }>("/events/"),
  getEvent: (slug: string) => request<EventPublic>(`/events/${encodeURIComponent(slug)}/`),
  getEventAvailability: (slug: string) =>
    request<EventAvailability>(`/events/${encodeURIComponent(slug)}/availability/`),
  getRegistrationOptions: (slug: string) =>
    request<EventRegistrationOptions>(`/events/${encodeURIComponent(slug)}/registration-options/`),

  // Participant dashboard, onboarding and public competition identity
  getDashboard: () => request<DashboardData>("/dashboard/"),
  completeOnboarding: () =>
    request<{ role: string; completed: boolean; completed_at: string | null }>("/onboarding/complete/", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  replayOnboarding: () =>
    request<{ role: string; completed: boolean; completed_at: string | null }>("/onboarding/replay/", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  getPublicCompetition: (eventSlug?: string) =>
    request<PublicCompetition>("/competition/public/" + (eventSlug ? `?event=${encodeURIComponent(eventSlug)}` : "")),

  // Registrations (participant)
  applyToEvent: (slug: string) =>
    request<ParticipantRegistration>("/registrations/", {
      method: "POST",
      body: JSON.stringify({ event: slug }),
    }),
  getMyRegistrations: () =>
    request<{ results: ParticipantRegistration[]; count: number }>("/me/registrations/"),
  cancelRegistration: (id: number, reason: string) =>
    request<ParticipantRegistration>(`/registrations/${id}/cancel/`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Notifications
  getNotifications: () => request<NotificationListResponse>("/notifications/"),
  markNotificationRead: (id: number) =>
    request<NotificationItem>(`/notifications/${id}/read/`, { method: "POST", body: JSON.stringify({}) }),
  markAllNotificationsRead: () =>
    request<{ updated: number; unread_count: number }>("/notifications/read-all/", {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Event administration
  getAdminEvents: () => request<{ results: AdminEvent[] }>("/admin/events/"),
  getAdminEvent: (id: number) => request<AdminEvent>(`/admin/events/${id}/`),
  createAdminEvent: (payload: EventWritePayload) =>
    request<AdminEvent>("/admin/events/", { method: "POST", body: JSON.stringify(payload) }),
  updateAdminEvent: (id: number, payload: EventWritePayload) =>
    request<AdminEvent>(`/admin/events/${id}/`, { method: "PATCH", body: JSON.stringify(payload) }),
  transitionEvent: (id: number, toState: string, reason: string) =>
    request<AdminEvent>(`/admin/events/${id}/transitions/`, {
      method: "POST",
      body: JSON.stringify({ to_state: toState, reason }),
    }),
  getEventStatistics: (id: number) => request<EventStatistics>(`/admin/events/${id}/statistics/`),
  getEventAllocations: (id: number) =>
    request<{ results: Allocation[] }>(`/admin/events/${id}/allocations/`),
  updateAllocation: (
    eventId: number,
    universityId: number,
    payload: {
      competitor_limit?: number | null;
      guest_limit?: number | null;
      force?: boolean;
      reason?: string;
    },
  ) =>
    request<Allocation>(`/admin/events/${eventId}/allocations/${universityId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // University administration
  getAdminUniversities: () => request<{ results: AdminUniversity[] }>("/admin/universities/"),
  createAdminUniversity: (payload: { name: string; short_name: string; type: string; active?: boolean }) =>
    request<AdminUniversity>("/admin/universities/", { method: "POST", body: JSON.stringify(payload) }),
  updateAdminUniversity: (
    id: number,
    payload: { name?: string; short_name?: string; type?: string; active?: boolean },
  ) =>
    request<AdminUniversity>(`/admin/universities/${id}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  getUniversityStatistics: (id: number) =>
    request<UniversityStatistics>(`/admin/universities/${id}/statistics/`),

  // Registration administration
  getAdminRegistrations: (params: {
    event?: string;
    university?: string;
    audience?: string;
    status?: string;
    page?: number;
    page_size?: number;
  }) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AdminRegistrationListResponse>(`/admin/registrations/${suffix}`);
  },
  getAdminRegistration: (id: number) => request<AdminRegistrationDetail>(`/admin/registrations/${id}/`),
  submitVerification: (
    id: number,
    payload: { verification_type: string; outcome: string; notes: string },
  ) =>
    request<{ verification: unknown; registration: AdminRegistrationDetail }>(
      `/admin/registrations/${id}/verification/`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  submitDecision: (id: number, payload: { decision: "APPROVED" | "REJECTED"; reason: string }) =>
    request<AdminRegistrationDetail>(`/admin/registrations/${id}/decision/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  extendRegistration: (id: number, reason: string) =>
    request<AdminRegistrationDetail>(`/admin/registrations/${id}/extend/`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
};
