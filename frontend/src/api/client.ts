import type {
  AdminChallengeActivity,
  AdminChallengeHistoryResponse,
  AdminChallengeReplaceResult,
  AdminEvent,
  AdminLeaderboardRow,
  AdminAnnouncementListResponse,
  AnnouncementAnalytics,
  AnnouncementItem,
  AnnouncementPreview,
  AnnouncementRecipient,
  AuditEntry,
  ChallengeCategoryItem,
  ChallengeItem,
  ChallengeListResponse,
  ChallengeResultsData,
  ChallengeTimerState,
  CertificatesResponse,
  CertificateType,
  CertificateVerification,
  CheckInListResponse,
  CheckInRecord,
  CheckInResult,
  CompetitionWorkspace,
  DashboardData,
  EventRegistrationOptions,
  PublicCompetition,
  UsernameAvailability,
  AdminCertificatesResponse,
  AdminDashboard,
  AdminOverview,
  AdminReportCatalogItem,
  AdminSearchResponse,
  AdminSettings,
  AdminUserSummary,
  AdminUsersResponse,
  AdminRegistrationDetail,
  AdminRegistrationListResponse,
  AdminUniversity,
  Allocation,
  EventAvailability,
  EventPublic,
  EventStatistics,
  EventWritePayload,
  LeaderboardData,
  LoginResponse,
  RetentionHoldItem,
  RetentionRunItem,
  ScoreAdjustmentItem,
  SubmissionHistoryItem,
  SubmissionResult,
  TicketItem,
  TicketListResponse,
  TicketStats,
  TourStateResponse,
  TourStateUpdate,
  OfficialCertificate,
  ParticipantSearchResponse,
  ProfileData,
  ProfileUpdatePayload,
  PublicParticipantProfile,
  MfaCompleteResponse,
  MfaEnrollResponse,
  NotificationItem,
  NotificationListResponse,
  NotificationSettings,
  ParticipantRegistration,
  RegisterRequest,
  RegisterResponse,
  Session,
  University,
  UniversityStatistics,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "/api/v1";
const CSRF_COOKIE_NAME = "kiut_csrftoken";

export function notificationStreamUrl(lastEventId?: number | null): string {
  const base = `${API_BASE}/notifications/stream/`;
  if (typeof lastEventId === "number" && lastEventId > 0) {
    return `${base}?last_event_id=${encodeURIComponent(String(lastEventId))}`;
  }
  return base;
}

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
    throw new ApiError(0, "NETWORK_ERROR", "Unable to connect. Please try again.");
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
    const skipSessionExpiry = [
      "/auth/login/",
      "/auth/logout/",
      "/auth/session/",
      "/auth/mfa/",
      "/auth/password/forgot/",
      "/auth/password/reset/",
      "/auth/email/verify/confirm/",
    ].some((prefix) => path.startsWith(prefix));
    if (response.status === 401 && !skipSessionExpiry && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("kiut:session-expired"));
    }
    const envelope = (payload ?? {}) as ErrorEnvelope;
    const err = envelope.error;
    if (err?.code || err?.message) {
      throw new ApiError(
        response.status,
        err?.code ?? "REQUEST_FAILED",
        err?.message ?? "The request could not be completed.",
        err?.details ?? {},
        err?.request_id,
      );
    }
    if (response.status >= 500) {
      throw new ApiError(
        response.status,
        "SERVICE_UNAVAILABLE",
        "The service is temporarily unavailable. Please try again shortly.",
      );
    }
    throw new ApiError(response.status, "REQUEST_FAILED", "The request could not be completed.");
  }
  return payload as T;
}

async function request<T>(path: string, options: RequestInit = {}, allowCsrfRetry = true): Promise<T> {
  if (isUnsafe((options.method ?? "GET").toUpperCase()) && !readCookie(CSRF_COOKIE_NAME)) {
    try {
      await fetch(`${API_BASE}/auth/session/`, { credentials: "include" });
    } catch {
      throw new ApiError(0, "NETWORK_ERROR", "Unable to connect. Please try again.");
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
    request<RegisterResponse>("/auth/register/", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  checkUsername: (username: string) =>
    request<UsernameAvailability>(`/auth/username-available/?username=${encodeURIComponent(username)}`),
  login: (identifier: string, password: string) =>
    request<LoginResponse>("/auth/login/", { method: "POST", body: JSON.stringify({ identifier, password }) }),
  updatePreferences: (publicListingOptOut: boolean) =>
    request<{ public_listing_opt_out: boolean }>("/auth/preferences/", {
      method: "PATCH",
      body: JSON.stringify({ public_listing_opt_out: publicListingOptOut }),
    }),
  getProfile: () => request<ProfileData>("/auth/profile/"),
  updateProfile: (payload: ProfileUpdatePayload) =>
    request<ProfileData>("/auth/profile/", {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  checkProfileUsername: (username: string) =>
    request<UsernameAvailability>(`/auth/profile/username-available/?username=${encodeURIComponent(username)}`),
  uploadProfilePhoto: (file: File) => {
    const form = new FormData();
    form.append("photo", file);
    return request<ProfileData>("/auth/profile/photo/", { method: "POST", body: form });
  },
  removeProfilePhoto: () => request<ProfileData>("/auth/profile/photo/", { method: "DELETE" }),
  searchParticipants: (query: string) =>
    request<ParticipantSearchResponse>(`/auth/participants/search/?q=${encodeURIComponent(query)}`),
  getParticipantProfile: (username: string) =>
    request<PublicParticipantProfile>(`/auth/participants/${encodeURIComponent(username)}/`),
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
  forgotPassword: (identifier: string) =>
    request<{ message: string }>("/auth/password/forgot/", {
      method: "POST",
      body: JSON.stringify({ identifier }),
    }),
  resetPassword: (token: string, newPassword: string, newPasswordConfirm: string) =>
    request<{ message: string }>("/auth/password/reset/", {
      method: "POST",
      body: JSON.stringify({ token, new_password: newPassword, new_password_confirm: newPasswordConfirm }),
    }),
  requestEmailVerification: () =>
    request<{ message: string }>("/auth/email/verify/request/", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  confirmEmailVerification: (token: string) =>
    request<{ message: string; email_verified: boolean }>("/auth/email/verify/confirm/", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  deactivateAccount: (currentPassword: string, confirm: boolean) =>
    request<{ message: string }>("/auth/account/deactivate/", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, confirm }),
    }),
  deleteAccount: (currentPassword: string, confirm: boolean) =>
    request<void>("/auth/account/delete/", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword, confirm }),
    }),
  regenerateMfaRecoveryCodes: (currentPassword: string) =>
    request<{ recovery_codes: string[]; message?: string }>("/auth/mfa/recovery-codes/", {
      method: "POST",
      body: JSON.stringify({ current_password: currentPassword }),
    }),
  getAdminOverview: () => request<AdminOverview>("/admin/overview/"),
  getAdminRoles: () => request<any>("/admin/roles/"),
  grantAdminAccess: (payload: any) => request<any>("/admin/roles/assign/", { method: "POST", body: JSON.stringify(payload) }),
  revokeAdminAccess: (payload: any) => request<any>("/admin/roles/revoke/", { method: "POST", body: JSON.stringify(payload) }),

  // New administration endpoints
  getAdminDashboard: () => request<AdminDashboard>("/admin/dashboard/"),
  createAdministrator: (payload: { full_name: string; username: string; email: string; password: string; role: string }) =>
    request<any>("/admin/administrators/", { method: "POST", body: JSON.stringify(payload) }),
  getAdminUsers: (params: Record<string, string | number | undefined> = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AdminUsersResponse>(`/admin/users/${suffix}`);
  },
  getAdminUser: (id: number) => request<any>(`/admin/users/${id}/`),
  updateAdminUser: (id: number, payload: any) =>
    request<any>(`/admin/users/${id}/`, { method: "PATCH", body: JSON.stringify(payload) }),
  setAdminUserStatus: (id: number, status: string, reason = "") =>
    request<any>(`/admin/users/${id}/status/`, { method: "POST", body: JSON.stringify({ status, reason }) }),
  resetAdminUserPassword: (id: number) =>
    request<{ temporary_password: string; sessions_revoked: number }>(`/admin/users/${id}/password-reset/`, { method: "POST", body: JSON.stringify({}) }),
  revokeAdminUserSessions: (id: number) =>
    request<{ sessions_revoked: number }>(`/admin/users/${id}/sessions/`, { method: "POST", body: JSON.stringify({}) }),
  adminSearch: (q: string) => request<AdminSearchResponse>(`/admin/search/?q=${encodeURIComponent(q)}`),
  getAdminCertificates: (params: Record<string, string | number | undefined> = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AdminCertificatesResponse>(`/admin/certificates/${suffix}`);
  },
  issueAdminCertificates: (registration_ids: number[]) =>
    request<any>("/admin/certificates/issue/", { method: "POST", body: JSON.stringify({ registration_ids }) }),
  revokeAdminCertificate: (id: number, reason: string) =>
    request<any>(`/admin/certificates/${id}/revoke/`, { method: "POST", body: JSON.stringify({ reason }) }),
  getAdminReports: () => request<{ results: AdminReportCatalogItem[] }>("/admin/reports/"),
  exportAdminReport: async (type: string, format: string, params: Record<string, string | number | undefined> = {}) => {
    const query = new URLSearchParams({ type, format });
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const response = await fetch(`${API_BASE}/admin/reports/export/?${query.toString()}`, { credentials: "include" });
    if (!response.ok) throw new Error("Export failed");
    return { blob: await response.blob(), filename: response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `${type}.csv` };
  },
  getAdminSettings: (params?: Record<string, string | undefined>) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params || {})) {
      if (value) query.set(key, value);
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AdminSettings>(`/admin/settings/${suffix}`);
  },
  previewAdminCertificate: async (payload: { registration_id: number; certificate_type?: string }) => {
    const response = await fetch(`${API_BASE}/admin/certificates/preview/`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRFToken": readCookie(CSRF_COOKIE_NAME) || "" },
      body: JSON.stringify(payload),
    });
    if (!response.ok) throw new Error("Preview failed");
    return response.blob();
  },

  // Configured competition registration options
  getRegistrationOptions: () => request<EventRegistrationOptions>("/registration-options/"),

  // Participant dashboard, onboarding and public competition identity
  getDashboard: () => request<DashboardData>("/dashboard/"),
  getCompetitionWorkspace: (slug: string) =>
    request<CompetitionWorkspace>(`/events/${encodeURIComponent(slug)}/workspace/`),
  getLeaderboard: (eventSlug?: string) =>
    request<LeaderboardData>(
      "/competition/leaderboard/" + (eventSlug ? `?event=${encodeURIComponent(eventSlug)}` : ""),
    ),
  getChallengeResults: (challengeId: number) =>
    request<ChallengeResultsData>(`/competition/challenges/${challengeId}/results/`),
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
  getTourState: (version: string) =>
    request<TourStateResponse>(`/onboarding/tour/?version=${encodeURIComponent(version)}`),
  updateTourState: (payload: TourStateUpdate) =>
    request<TourStateResponse>("/onboarding/tour/", {
      method: "PATCH",
      body: JSON.stringify(payload),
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
  getNotifications: (params?: { filter?: string; category?: string; limit?: number }) => {
    const query = new URLSearchParams();
    if (params?.filter && params.filter !== "all") query.set("filter", params.filter);
    if (params?.category) query.set("category", params.category);
    if (params?.limit) query.set("limit", String(params.limit));
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<NotificationListResponse>(`/notifications/${suffix}`);
  },
  getNotification: (id: number) => request<NotificationItem>(`/notifications/${id}/`),
  getNotificationCount: () => request<{ unread_count: number }>("/notifications/count/"),
  markNotificationRead: (id: number) =>
    request<NotificationItem>(`/notifications/${id}/read/`, { method: "POST", body: JSON.stringify({}) }),
  markAllNotificationsRead: () =>
    request<{ updated: number; unread_count: number }>("/notifications/read-all/", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  getNotificationSettings: () => request<NotificationSettings>("/notifications/settings/"),
  updateNotificationSettings: (payload: Partial<Pick<NotificationSettings, "sound_enabled" | "sound_tone" | "in_app_enabled" | "disabled_categories">>) =>
    request<NotificationSettings>("/notifications/settings/", {
      method: "PATCH",
      body: JSON.stringify(payload),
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

  // Competition challenges, hints and submissions
  getChallenges: (params: {
    event?: string;
    category?: string;
    difficulty?: string;
    status?: string;
    search?: string;
    points?: string;
    sort?: string;
    page?: number;
    page_size?: number;
  } = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<ChallengeListResponse>(`/competition/challenges/${suffix}`);
  },
  getChallenge: (id: number) => request<ChallengeItem>(`/competition/challenges/${id}/`),
  startChallenge: (id: number) =>
    request<ChallengeTimerState>(`/competition/challenges/${id}/start/`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  getChallengeTimer: (id: number) =>
    request<ChallengeTimerState>(`/competition/challenges/${id}/timer/`),
  getChallengeCategories: (eventSlug?: string) =>
    request<{ results: ChallengeCategoryItem[] }>(
      "/competition/challenge-categories/" + (eventSlug ? `?event=${encodeURIComponent(eventSlug)}` : ""),
    ),
  challengeTimerAction: (id: number, action: "start" | "pause" | "resume" | "reset") =>
    request<ChallengeTimerState>(`/competition/challenges/${id}/timer/`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),
  unlockHint: (challengeId: number, hintId: number) =>
    request<ChallengeItem>(`/competition/challenges/${challengeId}/hints/${hintId}/`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  submitFlag: (challengeId: number, flag: string) =>
    request<SubmissionResult>("/competition/submissions/", {
      method: "POST",
      body: JSON.stringify({ challenge_id: challengeId, flag }),
    }),
  getSubmissionHistory: (eventSlug?: string) =>
    request<{ results: SubmissionHistoryItem[]; count: number }>(
      "/competition/submissions/" + (eventSlug ? `?event=${encodeURIComponent(eventSlug)}` : ""),
    ),
  getEventChallengeMetadata: (slug: string) =>
    request<{ event: { id: number; slug: string; name: string }; results: ChallengeItem[] }>(
      `/events/${encodeURIComponent(slug)}/challenges/`,
    ),
  downloadAttachment: async (challengeId: number, attachmentId: number) => {
    const response = await fetch(`${API_BASE}/competition/challenges/${challengeId}/attachments/${attachmentId}/`, {
      credentials: "include",
    });
    if (!response.ok) {
      let message = "Download failed.";
      try {
        const payload = (await response.json()) as ErrorEnvelope;
        message = payload.error?.message ?? message;
      } catch {
        // keep default message
      }
      throw new ApiError(response.status, "DOWNLOAD_FAILED", message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="?([^";]+)"?/i);
    return { blob, filename: match?.[1] ?? `attachment-${attachmentId}` };
  },

  // Participant announcements, tickets
  getMyAnnouncements: () => request<{ results: AnnouncementItem[] }>("/my/announcements/"),
  getMyTickets: () => request<TicketListResponse>("/tickets/"),
  getMyTicket: (id: number) => request<TicketItem>(`/tickets/${id}/`),
  downloadTicketQr: async (id: number) => {
    const response = await fetch(`${API_BASE}/tickets/${id}/qr.png`, { credentials: "include" });
    if (!response.ok) {
      let message = "The QR code could not be downloaded.";
      try {
        const payload = (await response.json()) as ErrorEnvelope;
        message = payload.error?.message ?? message;
      } catch {
        // Keep the fallback message.
      }
      throw new ApiError(response.status, "DOWNLOAD_FAILED", message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="?([^";]+)"?/i);
    return { blob, filename: match?.[1] ?? `ticket-${id}-qr.png` };
  },
  getMyCertificates: () => request<CertificatesResponse>("/certificates/"),
  getMyCertificate: (id: number) => request<OfficialCertificate>(`/certificates/${id}/`),
  certificatePdfUrl: (id: number, download = false) =>
    `${API_BASE}/certificates/${id}/pdf/${download ? "?download=1" : ""}`,
  certificateSamplePdfUrl: (
    certificateType: CertificateType,
    position: 1 | 2 | 3 | null = null,
    download = false,
  ) => {
    const query = new URLSearchParams();
    if (certificateType === "WINNER") query.set("position", String(position ?? 1));
    if (download) query.set("download", "1");
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return `${API_BASE}/certificates/sample/${certificateType}/pdf/${suffix}`;
  },
  downloadCertificatePdf: async (id: number) => {
    const response = await fetch(`${API_BASE}/certificates/${id}/pdf/?download=1`, { credentials: "include" });
    if (!response.ok) {
      let message = "The certificate PDF could not be downloaded.";
      try {
        const payload = (await response.json()) as ErrorEnvelope;
        message = payload.error?.message ?? message;
      } catch {
        // Keep the fallback message.
      }
      throw new ApiError(response.status, "DOWNLOAD_FAILED", message);
    }
    const blob = await response.blob();
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="?([^";]+)"?/i);
    return { blob, filename: match?.[1] ?? `kiut-certificate-${id}.pdf` };
  },
  getCertificateVerification: (reference: string) =>
    request<CertificateVerification>(`/certificates/verify/${encodeURIComponent(reference)}/`),
  getParticipantAnnouncements: (slug: string) =>
    request<{ results: AnnouncementItem[] }>(`/events/${encodeURIComponent(slug)}/announcements/`),

  // Administrator challenge management
  getAdminChallenges: (
    eventId?: number,
    params: { category?: string; state?: string; difficulty?: string; search?: string } = {},
  ) => {
    const query = new URLSearchParams();
    if (eventId) query.set("event", String(eventId));
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "" && value !== "ALL") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<{ results: ChallengeItem[] }>(`/admin/challenges/${suffix}`);
  },
  getAdminChallengeCategories: () =>
    request<{ results: Array<{ slug?: string; name: string; description: string; order?: number }> }>(
      "/admin/challenge-categories/",
    ),
  getAdminChallengeActivity: (id: number) =>
    request<AdminChallengeActivity>(`/admin/challenges/${id}/activity/`),
  createChallenge: (payload: Record<string, unknown>) =>
    request<ChallengeItem>("/admin/challenges/", { method: "POST", body: JSON.stringify(payload) }),
  updateChallenge: (id: number, payload: Record<string, unknown>) =>
    request<ChallengeItem>(`/admin/challenges/${id}/`, { method: "PATCH", body: JSON.stringify(payload) }),
  lockChallenge: (id: number) =>
    request<ChallengeItem>(`/admin/challenges/${id}/lock/`, { method: "POST", body: JSON.stringify({}) }),
  blockChallenge: (id: number, reason: string) =>
    request<ChallengeItem>(`/admin/challenges/${id}/block/`, { method: "POST", body: JSON.stringify({ reason }) }),
  unblockChallenge: (id: number) =>
    request<ChallengeItem>(`/admin/challenges/${id}/unblock/`, { method: "POST", body: JSON.stringify({}) }),
  repairChallenge: (id: number, payload: Record<string, unknown>) =>
    request<ChallengeItem>(`/admin/challenges/${id}/repair/`, { method: "POST", body: JSON.stringify(payload) }),
  replaceChallenge: (id: number, payload: Record<string, unknown>) =>
    request<AdminChallengeReplaceResult>(`/admin/challenges/${id}/replace/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  getAdminChallengeHistory: (params: { filter?: string; event?: number; challenge?: number; search?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.filter && params.filter !== "ALL") query.set("filter", params.filter);
    if (params.event) query.set("event", String(params.event));
    if (params.challenge) query.set("challenge", String(params.challenge));
    if (params.search) query.set("search", params.search);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<AdminChallengeHistoryResponse>(`/admin/challenges/history/${suffix}`);
  },
  bulkPublishChallenges: (challengeIds: number[]) =>
    request<{ results: ChallengeItem[] }>("/admin/challenges/bulk-publish/", {
      method: "POST",
      body: JSON.stringify({ challenge_ids: challengeIds }),
    }),
  setChallengeFlag: (id: number, flag: string, reason: string) =>
    request<{ flag_configured: boolean }>(`/admin/challenges/${id}/flag/`, {
      method: "POST",
      body: JSON.stringify({ flag, reason }),
    }),
  uploadChallengeAttachment: (id: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<ChallengeItem>(`/admin/challenges/${id}/attachments/`, { method: "POST", body: form });
  },
  deleteChallengeAttachment: (challengeId: number, attachmentId: number) =>
    request<void>(`/admin/challenges/${challengeId}/attachments/${attachmentId}/`, { method: "DELETE" }),
  createHint: (challengeId: number, payload: Record<string, unknown>) =>
    request<ChallengeItem>(`/admin/challenges/${challengeId}/hints/`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateHint: (challengeId: number, hintId: number, payload: Record<string, unknown>) =>
    request<ChallengeItem>(`/admin/challenges/${challengeId}/hints/${hintId}/`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),

  // Administrator announcements
  getAdminAnnouncements: () => request<AdminAnnouncementListResponse>("/admin/announcements/"),
  createAnnouncement: (payload: Record<string, unknown>) =>
    request<AnnouncementItem>("/admin/announcements/", { method: "POST", body: JSON.stringify(payload) }),
  updateAnnouncement: (id: number, payload: Record<string, unknown>) =>
    request<AnnouncementItem>(`/admin/announcements/${id}/`, { method: "PATCH", body: JSON.stringify(payload) }),
  previewAnnouncement: (payload: Record<string, unknown>) =>
    request<AnnouncementPreview>("/admin/announcements/preview/", { method: "POST", body: JSON.stringify(payload) }),
  getAnnouncementRecipients: (eventId?: number) =>
    request<{ results: AnnouncementRecipient[]; count: number }>(`/admin/announcement-recipients/${eventId ? `?event_id=${eventId}` : ""}`),
  publishAnnouncement: (id: number) =>
    request<AnnouncementItem>(`/admin/announcements/${id}/publish/`, { method: "POST", body: JSON.stringify({}) }),

  // Scoring, leaderboard and event freeze/publish
  getAdminLeaderboard: (eventSlug: string) =>
    request<{ event: AdminEvent; results: AdminLeaderboardRow[]; count: number; frozen: boolean; internal_live_view: boolean }>(
      `/admin/leaderboard/?event=${encodeURIComponent(eventSlug)}`,
    ),
  getScoreAdjustments: () => request<{ results: ScoreAdjustmentItem[] }>("/admin/score-adjustments/"),
  createScoreAdjustment: (payload: { event: string; user_id: number; points: number; reason: string }) =>
    request<ScoreAdjustmentItem>("/admin/score-adjustments/", { method: "POST", body: JSON.stringify(payload) }),
  approveScoreAdjustment: (id: number) =>
    request<ScoreAdjustmentItem>(`/admin/score-adjustments/${id}/approve/`, { method: "POST", body: JSON.stringify({}) }),
  rejectScoreAdjustment: (id: number, reason: string) =>
    request<ScoreAdjustmentItem>(`/admin/score-adjustments/${id}/reject/`, { method: "POST", body: JSON.stringify({ reason }) }),
  reconcileScores: (eventSlug: string) =>
    request<{ consistent: boolean; solves: number; solve_ledger_entries: number; first_blood_duplicates: number }>(
      `/admin/leaderboard/reconcile/?event=${encodeURIComponent(eventSlug)}`,
    ),
  setScoreboardFreeze: (eventId: number, enabled: boolean, reason: string) =>
    request<AdminEvent>(`/admin/events/${eventId}/scoreboard-freeze/`, {
      method: "PATCH",
      body: JSON.stringify({ enabled, reason }),
    }),
  publishEventResults: (eventId: number, reason: string) =>
    request<AdminEvent>(`/admin/events/${eventId}/publish-results/`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Tickets and check-in
  getAdminTickets: (query = "") =>
    request<{ results: TicketItem[] }>(`/admin/tickets/${query ? `?query=${encodeURIComponent(query)}` : ""}`),
  reissueTicket: (registrationId: number) =>
    request<TicketItem>("/admin/tickets/reissue/", {
      method: "POST",
      body: JSON.stringify({ registration_id: registrationId }),
    }),
  getTicketCorrections: () =>
    request<{ results: Array<{ id: number; ticket_id: number; reason: string; status: string; replacement_ticket_id: number | null }> }>(
      "/admin/tickets/corrections/",
    ),
  requestTicketCorrection: (ticketId: number, reason: string) =>
    request<{ id: number; status: string }>("/admin/tickets/corrections/", {
      method: "POST",
      body: JSON.stringify({ ticket_id: ticketId, reason }),
    }),
  approveTicketCorrection: (id: number) =>
    request<{ id: number; status: string; replacement_ticket_id: number | null }>(`/admin/tickets/corrections/${id}/approve/`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  checkIn: (token: string) =>
    request<CheckInResult>("/checkin/", {
      method: "POST",
      body: JSON.stringify({ token }),
    }),
  manualCheckIn: (ticketId: number) =>
    request<CheckInResult>("/checkin/", {
      method: "POST",
      body: JSON.stringify({ ticket_id: ticketId, method: "MANUAL" }),
    }),
  lookupCheckIn: (query: string) =>
    request<{ results: TicketItem[]; count: number }>(`/checkin/lookup/?query=${encodeURIComponent(query)}`),
  getTicketStats: () => request<TicketStats>("/admin/tickets/stats/"),
  getAdminCheckIns: (params: Record<string, string | number | undefined> = {}) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.set(key, String(value));
    }
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<CheckInListResponse>(`/admin/checkins/${suffix}`);
  },
  getAdminCheckIn: (id: number) => request<CheckInRecord>(`/admin/checkins/${id}/`),

  // Audit and retention
  getAuditLogs: (params: { action?: string; event?: string } = {}) => {
    const query = new URLSearchParams();
    if (params.action) query.set("action", params.action);
    if (params.event) query.set("event", params.event);
    const suffix = query.toString() ? `?${query.toString()}` : "";
    return request<{ results: AuditEntry[]; count: number }>(`/admin/audit/${suffix}`);
  },
  runRetention: () =>
    request<{ runs: RetentionRunItem[]; count: number }>("/admin/retention/run/", {
      method: "POST",
      body: JSON.stringify({}),
    }),
  getRetentionRuns: () => request<{ results: RetentionRunItem[] }>("/admin/retention/run/"),
  getRetentionHolds: () => request<{ results: RetentionHoldItem[] }>("/admin/retention/holds/"),
  openRetentionHold: (payload: { event_id: number; category: string; reason: string }) =>
    request<RetentionHoldItem>("/admin/retention/holds/", { method: "POST", body: JSON.stringify(payload) }),
  closeRetentionHold: (id: number) =>
    request<RetentionHoldItem>(`/admin/retention/holds/${id}/close/`, { method: "POST", body: JSON.stringify({}) }),
};
