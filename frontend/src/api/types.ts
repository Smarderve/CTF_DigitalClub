export type AccountCategory = "COMPETITOR" | "GUEST" | "ADMINISTRATOR";

export interface University {
  id: number;
  name: string;
  short_name: string;
  type?: string;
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
