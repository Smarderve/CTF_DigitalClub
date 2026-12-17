export type AccountCategory = "COMPETITOR" | "GUEST" | "ADMINISTRATOR";

export interface University {
  id: number;
  name: string;
  short_name: string;
  type?: string;
}

export interface AdminUniversity extends University {
  type: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SessionUser {
  id: number;
  email: string;
  full_name: string;
  display_name: string;
  account_category: AccountCategory;
  account_status: string;
}

export interface Session {
  user: SessionUser;
  university: University | null;
  registration_number: string;
  is_administrator: boolean;
  permissions: string[];
  mfa_enabled: boolean;
  mfa_verified: boolean;
  roles: string[];
}

export interface RegisterRequest {
  audience: "COMPETITOR" | "GUEST";
  full_name: string;
  email: string;
  password: string;
  password_confirm: string;
  university: number;
  registration_number?: string;
  consent: boolean;
}

export interface LoginResponse {
  mfa_required: boolean;
  challenge_token?: string;
  enrollment_required?: boolean;
  session?: Session;
}

export interface MfaEnrollResponse {
  secret: string;
  otpauth_uri: string;
  qr_svg: string;
}

export interface MfaCompleteResponse {
  mfa_required: false;
  session: Session;
  recovery_codes?: string[];
}

export interface AdminOverview {
  users_total: number;
  competitors: number;
  guests: number;
  active_role_assignments: number;
  active_permission_grants: number;
  events: number;
  universities: number;
}

export type EventState =
  | "DRAFT"
  | "PUBLISHED"
  | "REGISTRATION_OPEN"
  | "REGISTRATION_CLOSED"
  | "ACTIVE"
  | "FROZEN"
  | "COMPLETED"
  | "ARCHIVED";

export interface EventPublic {
  id: number;
  name: string;
  slug: string;
  description: string;
  rules_text: string;
  state: EventState;
  timezone: string;
  registration_opens_at: string | null;
  registration_closes_at: string | null;
  starts_at: string | null;
  ends_at: string | null;
  registration_open: boolean;
  registration_message: string;
  scoreboard_freeze_enabled: boolean;
}

export interface AdminEvent extends EventPublic {
  created_by: { id: number; full_name: string; email: string } | null;
  responsible_administrator: { id: number; full_name: string; email: string } | null;
  competitor_capacity: number | null;
  competitor_reserved: number;
  competitor_available: number | null;
  guest_capacity: number | null;
  guest_reserved: number;
  guest_available: number | null;
  published_at: string | null;
  registration_closed_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  allowed_transitions: EventState[];
  previous_state?: EventState;
}

export interface EventWritePayload {
  name?: string;
  slug?: string;
  description?: string;
  rules_text?: string;
  timezone?: string;
  registration_opens_at?: string | null;
  registration_closes_at?: string | null;
  starts_at?: string | null;
  ends_at?: string | null;
  scoreboard_freeze_enabled?: boolean;
  competitor_capacity?: number | null;
  guest_capacity?: number | null;
  force?: boolean;
  reason?: string;
}

export interface EventAvailability {
  event: { id: number; slug: string; name: string; state: EventState };
  registration_open: boolean;
  university: University | null;
  audience: "COMPETITOR" | "GUEST" | null;
  competitor_available: boolean;
  guest_available: boolean;
  can_apply: boolean;
  message: string;
}

export type RegistrationStatus =
  | "SUBMITTED"
  | "SLOT_RESERVED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED"
  | "EXPIRED";

export type VerificationStatus = "UNVERIFIED" | "VERIFIED" | "FAILED" | "MORE_INFORMATION_REQUESTED";

export interface EventSummary {
  id: number;
  slug: string;
  name: string;
  state: EventState;
  starts_at: string | null;
  ends_at: string | null;
}

export interface ParticipantRegistration {
  id: number;
  event: EventSummary;
  university: University;
  audience: "COMPETITOR" | "GUEST";
  status: RegistrationStatus;
  registration_number: string;
  submitted_at: string;
  reservation_created_at: string | null;
  review_deadline_at: string | null;
  extension_granted_at: string | null;
  verification_status: VerificationStatus;
  information_request: { message: string; requested_at: string | null } | null;
  decision_reason: string;
  decided_at: string | null;
  cancelled_at: string | null;
  can_cancel: boolean;
}

export interface AdminRegistrationSummary {
  id: number;
  event: EventSummary;
  applicant: { id: number; full_name: string; email: string };
  university: University;
  audience: "COMPETITOR" | "GUEST";
  status: RegistrationStatus;
  registration_number: string;
  submitted_at: string;
  review_deadline_at: string | null;
  extension_count: number;
  verification_status: VerificationStatus;
  decided_at: string | null;
}

export interface RegistrationVerification {
  id: number;
  verification_type: string;
  outcome: string;
  notes: string;
  verifier: { id: number; full_name: string } | null;
  created_at: string;
}

export interface RegistrationTransition {
  id: number;
  from_status: string;
  to_status: string;
  reason: string;
  actor: { id: number; full_name: string } | null;
  created_at: string;
}

export interface AdminRegistrationDetail extends AdminRegistrationSummary {
  decision: "APPROVED" | "REJECTED" | null;
  decision_reason: string;
  decided_by: { id: number; full_name: string } | null;
  cancelled_at: string | null;
  cancellation_reason: string;
  capacity_released: boolean;
  released_at: string | null;
  release_reason: string;
  extension_granted_at: string | null;
  extension_reason: string;
  extended_by: { id: number; full_name: string } | null;
  verified_at: string | null;
  information_request: { message: string; requested_at: string | null } | null;
  verifications: RegistrationVerification[];
  transitions: RegistrationTransition[];
}

export interface AdminRegistrationListResponse {
  results: AdminRegistrationSummary[];
  count: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface Allocation {
  id: number;
  event_id: number;
  university: AdminUniversity | University;
  competitor_limit: number | null;
  competitor_reserved: number;
  competitor_available: number | null;
  competitor_unlimited: boolean;
  guest_limit: number | null;
  guest_reserved: number;
  guest_available: number | null;
  guest_unlimited: boolean;
  competitor_released: number;
  guest_released: number;
}

export interface EventStatistics {
  event_id: number;
  state: EventState;
  total_applications: number;
  status_counts: Record<RegistrationStatus, number>;
  by_audience: Record<"COMPETITOR" | "GUEST", { total: number; approved: number; pending: number }>;
  pending_reviews: number;
  approved: number;
  rejected: number;
  cancelled: number;
  expired: number;
  released_slots: number;
  capacity: {
    competitor_capacity: number | null;
    competitor_reserved: number;
    guest_capacity: number | null;
    guest_reserved: number;
  };
  universities: Array<{
    university: University;
    competitor_limit: number | null;
    competitor_reserved: number;
    competitor_available: number | null;
    guest_limit: number | null;
    guest_reserved: number;
    guest_available: number | null;
    competitor_released: number;
    guest_released: number;
    pending_reviews: number;
  }>;
}

export interface UniversityStatistics {
  university: AdminUniversity;
  totals: { events: number; applications: number; approved: number; pending_reviews: number };
  events: Array<{
    event: { id: number; name: string; slug: string; state: EventState };
    competitor_limit: number | null;
    competitor_reserved: number;
    competitor_available: number | null;
    guest_limit: number | null;
    guest_reserved: number;
    guest_available: number | null;
    applications: number;
    approved: number;
    pending_reviews: number;
    rejected: number;
    cancelled: number;
    expired: number;
    released: number;
  }>;
}

export interface NotificationItem {
  id: number;
  kind: string;
  title: string;
  message: string;
  data: Record<string, unknown>;
  event: { id: number; name: string; slug: string } | null;
  read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface NotificationListResponse {
  results: NotificationItem[];
  count: number;
  unread_count: number;
}
