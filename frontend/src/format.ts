import { ApiError } from "./api/client";

export const eventStateLabels: Record<string, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  REGISTRATION_OPEN: "Registration open",
  REGISTRATION_CLOSED: "Registration closed",
  ACTIVE: "Active",
  FROZEN: "Frozen",
  COMPLETED: "Completed",
  ARCHIVED: "Archived",
};

export const registrationStatusLabels: Record<string, string> = {
  SUBMITTED: "Submitted",
  SLOT_RESERVED: "Place reserved",
  UNDER_REVIEW: "Under review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
};

export const verificationStatusLabels: Record<string, string> = {
  UNVERIFIED: "Unverified",
  VERIFIED: "Verified",
  FAILED: "Verification failed",
  MORE_INFORMATION_REQUESTED: "More information requested",
};

export const ticketStatusLabels: Record<string, string> = {
  ACTIVE: "Active",
  REVOKED: "Revoked",
  CHECKED_IN: "Checked in",
  REPLACED: "Replaced",
  EXPIRED: "Expired",
};

export const challengeStateLabels: Record<string, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
  DISABLED: "Disabled",
  ARCHIVED: "Archived",
  BLOCKED: "Blocked",
};

export const difficultyLabels: Record<string, string> = {
  EASY: "Easy",
  MEDIUM: "Medium",
  HARD: "Hard",
  INSANE: "Insane",
  EXPERT: "Expert",
};

export const notificationCategoryLabels: Record<string, string> = {
  CHALLENGES: "Challenges",
  COMPETITION: "Competition",
  ANNOUNCEMENT: "Announcement",
  LEADERBOARD: "Leaderboard",
  CERTIFICATES: "Certificates",
  ACCOUNT: "Account",
  SECURITY: "Security",
  PROGRESSION: "Progression",
};

export const announcementTargetLabels: Record<string, string> = {
  ALL: "All registered participants",
  UNIVERSITY: "Participants from a university",
  COMPETITORS: "Challenger accounts",
  GUESTS: "Guest accounts",
  INDIVIDUALS: "Individual participants",
  ADMINISTRATORS: "Administrators",
};

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return "—";
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
  return `${String(minutes).padStart(2, "0")}m ${String(secs).padStart(2, "0")}s`;
}

export function formatElapsedMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "00:00";
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export const pointsModeLabels: Record<string, string> = {
  FIXED: "Fixed",
  DYNAMIC: "Dynamic",
};

export const submissionResultLabels: Record<string, string> = {
  CORRECT: "Correct",
  INCORRECT: "Incorrect",
  DUPLICATE: "Already solved",
  RATE_LIMITED: "Rate limited",
};

export const announcementAudienceLabels: Record<string, string> = {
  PUBLIC: "Public",
  COMPETITORS: "Competitors",
  GUESTS: "Guests",
  ADMINISTRATORS: "Administrators",
};

export const announcementStatusLabels: Record<string, string> = {
  DRAFT: "Draft",
  PUBLISHED: "Published",
};

export const adjustmentStatusLabels: Record<string, string> = {
  PENDING: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  APPLIED: "Applied",
};

export const retentionCategoryLabels: Record<string, string> = {
  ALL: "All records",
  IDENTITY_DOCUMENTS: "Identity documents",
  REGISTRATION_IDENTITY: "Registration identity data",
  SUBMISSIONS: "Submissions and attempts",
  CHECKINS: "Check-in records",
  AUDIT_LOGS: "Audit logs",
};

export const audienceLabels: Record<string, string> = {
  COMPETITOR: "Competitor",
  GUEST: "Attendee",
};

export const universityTypeLabels: Record<string, string> = {
  KIUT: "KIUT",
  OTHER: "Other university",
};

export function labelFor(map: Record<string, string>, value: string | null | undefined): string {
  if (!value) return "—";
  return map[value] ?? value.replaceAll("_", " ").toLowerCase();
}

export function formatDateTime(value: string | null | undefined, timeZone?: string): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }
}

export function formatMessageTimestamps(message: string): string {
  return message.replace(
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g,
    (value) => formatDateTime(value),
  );
}

export function formatEventDate(value: string | null | undefined, timeZone?: string): string {
  if (!value) return "Date to be confirmed";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return date.toLocaleDateString(undefined, {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  }
}

export function formatEventTimeRange(
  startsAt: string | null | undefined,
  endsAt: string | null | undefined,
  timeZone?: string,
): string {
  if (!startsAt && !endsAt) return "Time to be confirmed";
  const formatOne = (value: string | null | undefined) => {
    if (!value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    try {
      return date.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
        ...(timeZone ? { timeZone } : {}),
      });
    } catch {
      return date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false });
    }
  };
  return `${formatOne(startsAt)} – ${formatOne(endsAt)}`;
}

export function registrationDeadlineLabel(value: string | null | undefined, timeZone?: string): string {
  return value ? formatDateTime(value, timeZone) : "Open until organisers close registration";
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || Number.isNaN(bytes)) return "Unknown size";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unitIndex]}`;
}

export function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function fromDateTimeLocal(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function formatLimit(value: number | null | undefined): string {
  return value === null || value === undefined ? "Unlimited" : String(value);
}

export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function statusClass(status: string): string {
  if (["APPROVED", "VERIFIED", "ACTIVE", "CHECKED_IN", "CORRECT", "PUBLISHED", "COMPLETED"].includes(status)) {
    return "badge badge-success";
  }
  if (["REJECTED", "FAILED", "REVOKED", "DISABLED", "INCORRECT", "REPLACED", "BLOCKED"].includes(status)) {
    return "badge badge-danger";
  }
  if (
    ["UNDER_REVIEW", "SLOT_RESERVED", "PENDING", "MORE_INFORMATION_REQUESTED", "FROZEN", "UPCOMING", "DRAFT", "EXPIRED"].includes(
      status,
    )
  ) {
    return "badge badge-warning";
  }
  if (["REGISTRATION_OPEN", "REGISTRATION_CLOSED", "SUBMITTED", "CANCELLED"].includes(status)) {
    return "badge badge-info";
  }
  return "badge";
}
