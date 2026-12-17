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
  SLOT_RESERVED: "Reserved",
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

export const audienceLabels: Record<string, string> = {
  COMPETITOR: "Competitor",
  GUEST: "Guest",
};

export const universityTypeLabels: Record<string, string> = {
  KIUT: "KIUT",
  OTHER: "Other university",
};

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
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
  if (status === "APPROVED" || status === "VERIFIED" || status === "PASSED" || status === "ACTIVE") return "badge badge-success";
  if (status === "REJECTED" || status === "FAILED" || status === "FROZEN") return "badge badge-danger";
  if (status === "UNDER_REVIEW" || status === "SLOT_RESERVED" || status === "PENDING" || status === "MORE_INFORMATION_REQUESTED") {
    return "badge badge-warning";
  }
  if (status === "REGISTRATION_OPEN" || status === "PUBLISHED") return "badge badge-accent";
  return "badge";
}
