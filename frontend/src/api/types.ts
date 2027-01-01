export type AccountCategory = "COMPETITOR" | "GUEST" | "ADMINISTRATOR";

export interface AvatarVariant {
  id: string;
  background_type: "solid" | "gradient";
  background_color: string | null;
  gradient_from: string | null;
  gradient_to: string | null;
  gradient_direction: string | null;
  gradient_angle: number | null;
  silhouette_color: string;
  silhouette_design: string;
}

export interface University {
  id: number;
  name: string;
  short_name: string;
  type?: string;
  is_unlisted?: boolean;
}

export interface AdminUniversity extends University {
  type: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export type Gender = "MALE" | "FEMALE" | "RATHER_NOT_SAY";

export interface SessionUser {
  id: number;
  username: string;
  email: string;
  first_name?: string;
  last_name?: string;
  full_name: string;
  phone_number?: string;
  gender?: Gender;
  avatar_url?: string | null;
  avatar_variant?: AvatarVariant | null;
  display_name: string;
  account_category: AccountCategory;
  account_status: string;
  public_listing_opt_out: boolean;
  email_verified?: boolean;
}

export interface ProfileData {
  id: number;
  username: string;
  first_name: string;
  last_name: string;
  full_name: string;
  email: string;
  phone_number: string;
  gender: Gender;
  gender_label: string;
  avatar_url: string | null;
  avatar_variant?: AvatarVariant | null;
  public_listing_opt_out: boolean;
  account_category: AccountCategory;
  account_status: string;
  email_verified?: boolean;
  pending_email?: string | null;
  university: { id: number; name: string; short_name: string; is_unlisted?: boolean } | null;
}

export interface ProfileUpdatePayload {
  first_name?: string;
  last_name?: string;
  username?: string;
  email?: string;
  phone_number?: string;
  gender?: Gender;
  university?: number | null;
  other_university?: string;
  current_password?: string;
}

export interface ParticipantSearchResult {
  username: string;
  full_name: string;
  avatar_url: string | null;
  avatar_variant?: AvatarVariant | null;
  university: { name: string; short_name: string } | null;
  participation_category: string;
  rank: number | null;
  points: number | null;
  solves: number | null;
}

export interface ParticipantSearchResponse {
  results: ParticipantSearchResult[];
  count: number;
}

export interface ParticipantAchievement {
  id: string | number;
  type?: "ACHIEVEMENT" | "FIRST_BLOOD" | "LEVEL" | "TIER";
  achievement?: string;
  title: string;
  description?: string;
  challenge?: { id: number; title: string; category: string; difficulty: string } | null;
  xp?: number;
  solved_at?: string;
  created_at?: string;
}

export interface PublicParticipantProfile {
  username: string;
  full_name: string;
  avatar_url: string | null;
  avatar_variant?: AvatarVariant | null;
  university: { name: string; short_name: string } | null;
  participation_category: string;
  event: { name: string; slug: string };
  standing: { rank: number; points: number; solves: number; first_bloods?: number } | null;
  progression: DashboardProgression;
  competition: {
    position: number | null;
    points: number | null;
    solved: number;
    flags_submitted: number;
    first_bloods: number;
    frozen: boolean;
  };
  first_blood_achievements: Array<{
    id: number;
    achievement: string;
    title: string;
    challenge: { id: number; title: string; category: string; difficulty: string };
    solved_at: string;
    competition_points: number;
  }>;
  achievement_history: ParticipantAchievement[];
  profile_listed: boolean;
  generated_at: string;
}

export interface Session {
  user: SessionUser;
  university: University | null;
  registration_number: string;
  is_administrator: boolean;
  permissions: string[];
  mfa_enabled: boolean;
  mfa_verified: boolean;
  must_change_password?: boolean;
  roles: string[];
}

export interface RegisterRequest {
  first_name: string;
  last_name: string;
  username: string;
  email: string;
  phone_number: string;
  gender?: Gender;
  password: string;
  password_confirm: string;
  university: number | null;
  other_university?: string;
  audience: "COMPETITOR" | "GUEST";
  consent: boolean;
}

export interface RegisterResponse {
  id: number;
  username: string;
  email: string;
  first_name: string;
  last_name: string;
  full_name: string;
  phone_number: string;
  account_category: AccountCategory;
  account_status: string;
  application: ParticipantRegistration;
  session: Session;
  message: string;
  email_verification_sent?: boolean;
}

export interface UsernameAvailability {
  username: string;
  available: boolean;
  message: string;
  suggestions: string[];
}

export interface ParticipationOption {
  type: "COMPETITOR" | "GUEST";
  label: string;
  remaining: number | null;
  unlimited: boolean;
  available: boolean;
  status: "AVAILABLE" | "FULLY_BOOKED" | "REGISTRATION_CLOSED";
  available_label: string;
  reason: string;
}

export interface CollegeOption {
  university: University;
  challenger: ParticipationOption;
  guest: ParticipationOption;
  competitor_available: boolean;
  guest_available: boolean;
  both_full: boolean;
  registration_open: boolean;
}

export interface EventContact {
  configured: boolean;
  name: string;
  email: string;
  phone: string;
  note: string;
}

export interface EventRegistrationOptions {
  event: {
    id: number;
    slug: string;
    name: string;
    state: EventState;
    starts_at: string | null;
    ends_at: string | null;
    registration_open: boolean;
    registration_message: string;
  };
  universities: CollegeOption[];
  contact: EventContact;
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
  contact?: { name: string; email: string; phone: string; note: string };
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
  leadership_contact_name?: string;
  leadership_contact_email?: string;
  leadership_contact_phone?: string;
  leadership_contact_note?: string;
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
  applicant: {
    id: number;
    username: string;
    full_name: string;
    first_name?: string;
    last_name?: string;
    email: string;
    phone_number?: string;
    avatar_url?: string | null;
    avatar_variant?: AvatarVariant | null;
  };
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
  college_id_document: {
    original_name: string;
    content_type: string;
    size: number;
    uploaded_at: string | null;
    download_url: string;
  } | null;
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

export interface DashboardLeaderboardEntry {
  rank: number;
  username: string;
  full_name?: string;
  avatar_url?: string | null;
  avatar_variant?: AvatarVariant | null;
  university: { name: string; short_name: string } | null;
  points: number;
  solves: number;
  first_bloods?: number;
}

export interface LeaderboardData {
  event: EventPublic | null;
  competition_status: "UPCOMING" | "ACTIVE" | "COMPLETED" | "NOT_STARTED";
  competition_active: boolean;
  frozen: boolean;
  leaderboard: { results: DashboardLeaderboardEntry[]; count: number };
  my_standing: DashboardLeaderboardEntry | null;
  hidden_from_standings: boolean;
  stats: { approved_participants: number; listed_participants: number };
  ranking_rule: string;
}

export interface ChallengeResultRow {
  rank: number;
  username: string;
  avatar_url?: string | null;
  avatar_variant?: AvatarVariant | null;
  university: { name: string; short_name: string } | null;
  points: number;
  solved_at: string;
  started_at?: string | null;
  time_spent_seconds?: number | null;
  first_blood: boolean;
}

export interface ChallengeCategoryItem {
  order: number;
  slug: string;
  name: string;
  description: string;
  challenge_count: number;
  solved_count: number;
  completion_percent: number;
  points_total: number;
}

export interface ChallengeTimerState {
  challenge_id: number;
  status: "NOT_STARTED" | "RUNNING" | "PAUSED" | "COMPLETED";
  running: boolean;
  started_at: string | null;
  completed_at: string | null;
  accumulated_ms: number;
  elapsed_ms: number;
  server_time: string;
}

export interface AdminChallengeHistoryEntry {
  id: number;
  action_code: string;
  action_label: string;
  challenge_id: number | null;
  challenge_title: string;
  actor: { id: number; username: string; full_name: string } | null;
  reason: string;
  created_at: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  event_id: number | null;
}

export interface AdminChallengeHistoryResponse {
  results: AdminChallengeHistoryEntry[];
  count: number;
  filter: string;
  filters: Array<{ key: string; label: string }>;
  block_reasons: Array<{ key: string; label: string }>;
}

export interface AdminChallengeReplaceResult {
  mode: "in_place" | "new_record";
  challenge: ChallengeItem;
  previous_challenge: { id: number; title: string; state: string };
  warnings: string[];
}

export interface AdminChallengeActivity {
  challenge: { id: number; title: string; category: string; category_slug?: string };
  solve_count: number;
  first_blood: { username: string | null; at: string | null };
  submission_counts: { total: number; correct: number; incorrect: number; duplicate: number };
  solvers: Array<{
    username: string;
    university: string | null;
    points: number;
    solved_at: string;
    time_spent_seconds: number | null;
    first_blood: boolean;
  }>;
  recent_submissions: Array<{
    id: number;
    username: string;
    result: string;
    points_awarded: number;
    created_at: string;
  }>;
}

export interface ChallengeResultsData {
  challenge: { id: number; title: string; category: string; difficulty: string };
  frozen: boolean;
  results: ChallengeResultRow[];
  count: number;
  message: string;
}

export interface AnnouncementItem {
  id: number;
  kind: string;
  title: string;
  message: string;
  created_at: string;
  read: boolean;
}

export interface OfficialAnnouncement {
  id: number;
  event: { id: number; name: string; slug: string };
  title: string;
  body: string;
  audience: string;
  published_at: string | null;
}

export interface DashboardCompetition {
  event: EventPublic;
  registration: {
    id: number;
    status: RegistrationStatus;
    audience: "COMPETITOR" | "GUEST";
    verification_status: VerificationStatus;
    submitted_at: string | null;
    review_deadline_at: string | null;
    decision_reason: string;
    can_cancel: boolean;
  };
  approved: boolean;
  /** Challenge participation does not wait for administrator approval. */
  challenge_access?: boolean;
  competition_status: "UPCOMING" | "ACTIVE" | "COMPLETED" | "NOT_STARTED";
  competition_active: boolean;
  countdown_target: string | null;
  workspace_url: string;
}

export interface ProgressionTier {
  key: string;
  label: string;
  min_xp: number;
  description: string;
}

export interface DashboardProgression {
  xp: number;
  level: number;
  tier: ProgressionTier;
  level_xp: number;
  level_xp_required: number;
  level_xp_remaining: number;
  level_start_xp: number;
  level_end_xp: number;
  level_progress_pct: number;
  next_tier: (ProgressionTier & { xp_required: number; xp_remaining: number }) | null;
  formula?: string;
}

export interface DashboardActivityItem {
  id: string;
  type: "SOLVE" | "FIRST_BLOOD" | "ATTEMPT" | "ACHIEVEMENT" | "RANK" | "LEVEL";
  title: string;
  description: string;
  challenge: { id: number; title: string; category: string; difficulty: string } | null;
  points: number;
  first_blood?: boolean;
  created_at: string;
}

export interface DashboardInsights {
  categories: Array<{ slug?: string; category: string; total: number; solved: number; percent: number }>;
  difficulties: Array<{ difficulty: string; total: number; solved: number; percent: number }>;
  first_blood_history: Array<{
    id: number;
    challenge: { id: number; title: string; category: string; difficulty: string };
    points: number;
    solved_at: string;
  }>;
  recent_points: Array<{
    id: number;
    points: number;
    entry_type: string;
    reason: string;
    created_at: string;
  }>;
}

export interface DashboardPerformance {
  score: number;
  solved: number;
  released: number;
  attempts: number;
  correct_submissions: number;
  incorrect_submissions: number;
  duplicate_submissions: number;
  not_accepted_submissions: number;
  first_bloods: number;
  position: number | null;
  position_available: boolean;
  position_reason: "FROZEN" | "HIDDEN" | "UNAVAILABLE" | null;
  progression: DashboardProgression;
  insights: DashboardInsights;
}

export interface DashboardNotificationItem {
  id: number;
  kind: string;
  category?: string;
  title: string;
  message: string;
  action_url?: string;
  sender?: { id: number; name: string; username?: string; avatar_url?: string | null; avatar_variant?: AvatarVariant | null } | null;
  published_at?: string | null;
  announcement_id?: number | null;
  read: boolean;
  created_at: string;
}

export interface DashboardData {
  role: "CHALLENGER" | "GUEST";
  username: string;
  first_name?: string;
  last_name?: string;
  full_name: string;
  email?: string;
  phone_number?: string;
  gender?: Gender;
  avatar_url?: string | null;
  avatar_variant?: AvatarVariant | null;
  account_status: string;
  public_listing_opt_out: boolean;
  university: { id: number; name: string; short_name: string; is_unlisted?: boolean } | null;
  event: EventPublic | null;
  registration: {
    id: number;
    status: RegistrationStatus;
    audience: "COMPETITOR" | "GUEST";
    verification_status: VerificationStatus;
    submitted_at: string | null;
    review_deadline_at: string | null;
    decision_reason: string;
    can_cancel: boolean;
  } | null;
  competitions?: DashboardCompetition[];
  approved: boolean;
  /** Challenge participation does not wait for administrator approval. */
  challenge_access?: boolean;
  competition_status: "UPCOMING" | "ACTIVE" | "COMPLETED" | "NOT_STARTED";
  competition_active: boolean;
  countdown_target: string | null;
  leaderboard: { results: DashboardLeaderboardEntry[]; count: number; frozen?: boolean };
  my_standing?: DashboardLeaderboardEntry | null;
  hidden_from_standings?: boolean;
  performance?: DashboardPerformance | null;
  announcements: DashboardNotificationItem[];
  official_announcements?: OfficialAnnouncement[];
  onboarding: { role: "CHALLENGER" | "GUEST"; completed: boolean; completed_at: string | null };
  ticket: { available: boolean; message: string };
  dashboard_message: string;
  challenges?: { available: boolean; message: string; items: ChallengeItem[] };
  recommended_challenges?: ChallengeItem[];
  new_challenges?: ChallengeItem[];
  activity?: DashboardActivityItem[];
  solve_history?: SubmissionHistoryItem[];
  certificate?: { available: boolean; message: string };
}

export interface TourStateResponse {
  role: "COMPETITOR" | "GUEST" | "ADMIN";
  version: string;
  completed: boolean;
  dismissed: boolean;
  started: boolean;
  last_step: number;
  updated_at: string | null;
  completed_at: string | null;
}

export interface TourStateUpdate {
  version: string;
  completed?: boolean;
  dismissed?: boolean;
  started?: boolean;
  last_step?: number;
}

export interface WorkspaceChallengeMetadata {
  id: number;
  title: string;
  category: string;
  category_slug?: string;
  difficulty: string;
}

export interface CompetitionWorkspace {
  event: EventPublic;
  role: "CHALLENGER" | "GUEST";
  username: string;
  workspace_access: boolean;
  workspace_message: string;
  registration: DashboardData["registration"];
  approved: boolean;
  /** Challenge participation does not wait for administrator approval. */
  challenge_access?: boolean;
  competition_status: "UPCOMING" | "ACTIVE" | "COMPLETED" | "NOT_STARTED";
  competition_active: boolean;
  countdown_target: string | null;
  challenges: {
    available: boolean;
    message: string;
    items: ChallengeItem[];
    metadata: WorkspaceChallengeMetadata[];
    released_count: number;
  };
  progress: { released_challenges: number; solved_challenges: number; total_score: number } | null;
  leaderboard: { results: DashboardLeaderboardEntry[]; count: number; frozen: boolean };
  activity: unknown[];
  first_bloods: unknown[];
  my_standing: DashboardLeaderboardEntry | null;
  submission_history: SubmissionHistoryItem[];
  announcements: AnnouncementItem[];
  stats: { approved_participants: number; listed_participants: number };
}

export interface PublicCompetition {
  event: EventPublic | null;
  results: DashboardLeaderboardEntry[];
  leaderboard: { results: DashboardLeaderboardEntry[]; count: number };
  activity: unknown[];
  first_bloods: unknown[];
  stats: { approved_participants: number; listed_participants: number; hidden_participants: number };
}

export interface NotificationItem {
  id: number;
  kind: string;
  category: string;
  title: string;
  message: string;
  action_url?: string;
  destination?: string;
  sender?: { id: number; name: string; username?: string; avatar_url?: string | null; avatar_variant?: AvatarVariant | null } | null;
  published_at?: string | null;
  announcement_id?: number | null;
  data: Record<string, unknown>;
  event: { id: number; name: string; slug: string } | null;
  read: boolean;
  read_at: string | null;
  created_at: string;
  unread_count?: number;
}

export interface NotificationListResponse {
  results: NotificationItem[];
  count: number;
  unread_count: number;
}

export interface NotificationToneOption {
  value: string;
  label: string;
}

export interface NotificationSettings {
  sound_enabled: boolean;
  sound_tone?: string;
  default_sound_tone?: string;
  available_sound_tones?: NotificationToneOption[];
  in_app_enabled: boolean;
  disabled_categories: string[];
  optional_categories: string[];
  essential_categories: string[];
  updated_at: string;
}

export interface ChallengeAttachment {
  id: number;
  filename: string;
  content_type: string;
  size: number;
  uploaded_at?: string;
}

export interface ChallengeHint {
  id: number;
  order: number;
  title: string;
  released?: boolean;
  unlocked: boolean;
  body?: string;
  released_at?: string | null;
}

export interface ChallengeItem {
  id: number;
  title: string;
  slug?: string;
  description?: string;
  category: string;
  category_slug?: string;
  difficulty: string;
  points_mode?: string;
  current_points?: number;
  first_blood_bonus_points?: number;
  effective_first_blood_bonus_points?: number;
  first_blood_username?: string | null;
  first_blood_avatar_url?: string | null;
  first_blood_avatar_variant?: AvatarVariant | null;
  attempt_count?: number;
  solve_count?: number;
  hint_limit?: number | null;
  hints?: ChallengeHint[];
  attachments?: ChallengeAttachment[];
  solved?: boolean;
  published_at?: string | null;
  is_new?: boolean;
  recommendation_reason?: string;
  release_at?: string | null;
  lock_at?: string | null;
  locked_at?: string | null;
  is_locked?: boolean;
  first_blood_at?: string | null;
  state?: string;
  is_blocked?: boolean;
  blocked_at?: string | null;
  block_reason?: string;
  blocked_by_username?: string | null;
  blocked_from_state?: string;
  replaces_id?: number | null;
  replaced_by_id?: number | null;
  replacement_note?: string;
  flag_configured?: boolean;
  fixed_points?: number;
  initial_points?: number;
  minimum_points?: number;
  decay_span?: number;
  order?: number;
  public_writeup?: string;
  event_id?: number;
  can_start?: boolean;
  started_at?: string | null;
  timer_status?: string | null;
}

export interface ChallengeListResponse {
  available: boolean;
  message: string;
  total?: number;
  count?: number;
  page?: number;
  page_size?: number;
  pages?: number;
  summary?: { total: number; solved: number; unsolved: number };
  challenges: ChallengeItem[];
}

export interface SubmissionResult {
  result: string;
  correct: boolean;
  duplicate: boolean;
  message: string;
  points_awarded: number;
  base_points?: number;
  first_blood: boolean;
  first_blood_bonus?: number;
  time_spent_seconds?: number | null;
  total_score: number;
  submission_id?: number;
}

export interface SubmissionHistoryItem {
  id: number;
  challenge: { id: number; title: string; category: string };
  result: string;
  points_awarded: number;
  created_at: string;
}

export interface AnnouncementItem {
  id: number;
  event: { id: number; name: string; slug: string };
  title: string;
  body: string;
  category?: string;
  audience: string;
  target_type?: string;
  target_university?: { id: number; name: string; short_name?: string } | null;
  target_users?: Array<{ id: number; username: string; full_name: string }>;
  action_url?: string;
  source?: string;
  sender?: { id: number; name: string; username?: string; avatar_url?: string | null; avatar_variant?: AvatarVariant | null } | null;
  published_at: string | null;
  status?: string;
  stats?: {
    intended_recipients: number;
    delivered: number;
    read_count: number;
    unread_count: number;
    read_percentage: number;
  };
  revisions?: Array<{ title: string; body: string; audience: string; edited_at: string }>;
}

export interface AnnouncementAnalytics {
  total_published: number;
  total_recipients: number;
  total_read: number;
  total_unread: number;
  read_percentage: number;
}

export interface AdminAnnouncementListResponse {
  results: AnnouncementItem[];
  analytics: AnnouncementAnalytics;
}

export interface AnnouncementRecipient {
  id: number;
  username: string;
  full_name: string;
  email: string;
  audience: string;
  account_category: string;
  university: { id: number; name: string; short_name?: string } | null;
}

export interface AnnouncementPreview {
  title: string;
  message: string;
  category: string;
  target_type: string;
  audience: string;
  action_url: string;
  event: { id: number; name: string; slug: string };
  target_count: number;
  sample_recipients: Array<{ id: number; username: string; full_name: string }>;
}

export interface TicketItem {
  id: number;
  reference: string;
  event: { id: number; name: string; slug: string };
  status: string;
  ticket_status?: string;
  issued_at: string;
  revoked_at: string | null;
  checked_in_at: string | null;
  replacement_of_id: number | null;
  token?: string;
  qr_svg?: string;
  qr_png_url?: string;
  full_name?: string;
  username?: string;
  email?: string;
  phone_number?: string;
  avatar_url?: string | null;
  avatar_variant?: AvatarVariant | null;
  university?: string;
  university_name?: string;
  audience?: string;
  participation_category?: string;
  participant_type?: string;
  check_in_status?: string;
  check_in?: {
    id: number;
    method: string;
    checked_in_at: string;
    operator_id: number | null;
    operator_name: string;
    operator_username: string;
  } | null;
}

export interface TicketStats {
  issued: number;
  verified: number;
  unverified: number;
  remaining: number;
  revoked: number;
  invalid_attempts: number;
}

export interface CheckInRecord {
  id: number;
  ticket_id: number;
  ticket_reference: string;
  full_name: string;
  username: string;
  email: string;
  phone_number: string;
  avatar_url?: string | null;
  avatar_variant?: AvatarVariant | null;
  university?: string;
  university_name?: string;
  audience?: string;
  participation_category?: string;
  participant_type?: string;
  ticket_status?: string;
  check_in_status?: string;
  issued_at?: string;
  checked_in_at?: string;
  registration_id: number;
  method: string;
  operator_id: number | null;
  operator_name: string;
  operator_username: string;
  notes: string;
  reversed_at: string | null;
  reversed_by_name: string;
  reversal_reason: string;
  active: boolean;
  qr_svg?: string | null;
}

export interface CheckInListResponse {
  results: CheckInRecord[];
  count: number;
  page: number;
  page_size: number;
  pages: number;
  totals: { total: number; active: number; reversed: number; today: number };
}

export interface TicketEligibility {
  account_created: boolean;
  email_verified: boolean;
  ticket_eligible: boolean;
}

export interface TicketListResponse {
  results: TicketItem[];
  count: number;
  message?: string;
  eligibility?: TicketEligibility;
}

export interface CheckInResult {
  result: string;
  message: string;
  ticket: TicketItem;
  check_in_id?: number;
  checked_in_at?: string | null;
}

export type CertificateType = "COMPETITOR_PARTICIPATION" | "WINNER" | "GUEST_ATTENDANCE";

export interface OfficialCertificate {
  id: number;
  reference: string;
  mode: "OFFICIAL";
  status: string;
  certificate_type: CertificateType;
  certificate_type_label: string;
  title: string;
  category: "COMPETITOR" | "GUEST";
  category_label: string;
  position: 1 | 2 | 3 | null;
  position_label: string | null;
  participant_name: string;
  university: string;
  university_short_name: string;
  event_name: string;
  event_date: string;
  wording: string;
  issued_at: string;
  signatories: CertificateSignatory[];
  designations: string[];
  verification_url: string;
  pdf_url: string;
}

export interface CertificateSignatory {
  name: string;
  role: string;
}

export interface CertificateVerification {
  valid: boolean;
  sample: boolean;
  status: string;
  reference: string;
  certificate_type: CertificateType;
  certificate_type_label: string;
  title: string;
  category: "COMPETITOR" | "GUEST";
  category_label: string;
  position: 1 | 2 | 3 | null;
  position_label: string | null;
  participant_name: string;
  university: string;
  university_short_name?: string;
  event_name: string;
  event_date: string;
  issued_at: string | null;
  revoked_at: string | null;
  verification_url: string;
  wording?: string;
  signatories?: CertificateSignatory[];
  designations?: string[];
  pdf_url?: string;
}

export interface OfficialCertificateState {
  available: boolean;
  reason: string;
  certificates: OfficialCertificate[];
}

export interface CertificatesResponse {
  official: OfficialCertificateState;
}

export interface AdminLeaderboardRow {
  rank: number;
  user_id?: number;
  username: string;
  full_name?: string;
  email?: string;
  university: { name: string; short_name: string };
  points: number;
  solves: number;
  public_listing_opt_out?: boolean;
  final_score_reached_at?: string | null;
}

export interface ScoreAdjustmentItem {
  id: number;
  event_id: number;
  user_id: number;
  points: number;
  reason: string;
  requires_dual_approval: boolean;
  status: string;
  requested_by_id: number;
  approved_by_id: number | null;
  approved_at: string | null;
  created_at: string;
}

export interface AuditEntry {
  id: number;
  actor_id: number | null;
  actor_username: string | null;
  action_code: string;
  target_type: string;
  target_id: string;
  event_id: number | null;
  reason: string;
  outcome: string;
  created_at: string;
}

export interface RetentionRunItem {
  id?: number;
  run_at?: string;
  category: string;
  affected_count: number;
  skipped_count: number;
  details: Record<string, unknown>;
}

export interface RetentionHoldItem {
  id: number;
  event_id: number;
  user_id: number | null;
  category: string;
  reason: string;
  active: boolean;
  opened_at: string;
  closed_at: string | null;
}

export interface AdminDashboard {
  event: {
    id: number;
    name: string;
    slug: string;
    state: string;
    state_label: string;
    registration_window_open: boolean;
    registration_reason: string;
    registration_opens_at: string | null;
    registration_closes_at: string | null;
    starts_at: string | null;
    ends_at: string | null;
    timezone: string;
    leaderboard_public: boolean;
    scoreboard_freeze_enabled: boolean;
    results_published_at: string | null;
    published_challenges: number;
    challenges_available: boolean;
    first_blood_bonus_points: number;
    competitor_capacity: number | null;
    guest_capacity: number | null;
  } | null;
  generated_at: string;
  users: { total: number; competitors: number; guests: number; administrators: number };
  applications: { pending: number; approved: number; rejected: number; expired: number; cancelled: number; total: number };
  challenges: {
    total: number;
    published: number;
    draft: number;
    archived: number;
    by_category?: Array<{ slug: string; name: string; count: number; published: number }>;
  };
  tickets: { issued: number; verified: number; not_checked_in: number; revoked: number };
  certificates: { issued: number; revoked: number; pending_issuance: number; eligible_without: number; eligible_recipients: number };
  activity: { successful_submissions: number; incorrect_submissions: number; active_competitors: number; total_solvers: number; leaderboard_entries: number };
  attention: { key: string; label: string; count: number; url: string; severity: string }[];
  recent_activity: { type: string; title: string; subtitle: string; timestamp: string; url: string }[];
  charts: any;
  operational: { pending_score_adjustments: number; pending_ticket_corrections: number; checkins_today: number };
}

export interface AdminUserSummary {
  id: number;
  avatar_url: string;
  avatar_variant?: AvatarVariant | null;
  full_name: string;
  username: string;
  email: string;
  phone_number: string;
  university: { id: number; name: string; short_name: string } | null;
  account_category: string;
  effective_category: string;
  is_administrator: boolean;
  account_status: string;
  is_active: boolean;
  registration_number: string;
  email_verified: boolean;
  created_at: string;
  last_login_at: string | null;
  roles: string[];
  permissions_individual: string[];
}

export interface AdminUsersResponse {
  results: AdminUserSummary[];
  count: number;
  page: number;
  page_size: number;
  pages: number;
  summary: { all: number; administrators: number; competitors: number; guests: number; suspended: number };
}

export interface AdminSearchGroup {
  key: string;
  label: string;
  results: { id: number; title: string; subtitle: string; meta: string; url: string }[];
}

export interface AdminSearchResponse {
  query: string;
  groups: AdminSearchGroup[];
  total: number;
}

export interface AdminCertificateRecipient {
  registration_id: number;
  user_id: number;
  full_name: string;
  username: string;
  email: string;
  avatar_url: string;
  avatar_variant?: AvatarVariant | null;
  university: { id: number; name: string; short_name: string } | null;
  account_type: string;
  is_winner: boolean;
  eligible: boolean;
  reason: string;
  expected_certificates: any[];
  pending_certificates: any[];
  certificates: any[];
  has_issued: boolean;
  has_revoked: boolean;
  has_pending: boolean;
}

export interface AdminCertificatesResponse {
  event: { id: number; name: string; slug: string; state: string } | null;
  summary: any;
  results: AdminCertificateRecipient[];
  count: number;
  page: number;
  page_size: number;
  pages: number;
}

export interface AdminReportCatalogItem {
  key: string;
  label: string;
  allowed: boolean;
  formats: string[];
}

export interface AdminSettings {
  event: any;
}
