export type TourRole = "competitor" | "guest" | "admin";

export type TourRoute = string | "first-challenge" | "workspace";

export interface TourSegment {
  /** Route to show for this segment. Leave empty to keep the current page. */
  route?: TourRoute;
  target: string;
  title?: string;
  body?: string;
  instruction?: string;
  openAccountMenu?: boolean;
  openMobileNav?: boolean;
  openAdminSettings?: boolean;
}

export interface TourFinish {
  title: string;
  body: string;
}

export interface TourStep {
  id: string;
  title: string;
  body: string;
  instruction?: string;
  route?: TourRoute;
  target?: string;
  /** Optional short sequence of highlights inside one numbered step. */
  segments?: TourSegment[];
  finish?: TourFinish;
  openAccountMenu?: boolean;
  openMobileNav?: boolean;
  openAdminSettings?: boolean;
}

export interface TourDefinition {
  role: TourRole;
  version: string;
  estimatedMinutes: number;
  welcomeBody: string;
  helpSummary: string[];
  steps: TourStep[];
}

export interface StoredTourState {
  completed: boolean;
  dismissed: boolean;
  started: boolean;
  last_step: number;
  updated_at: string | null;
  completed_at: string | null;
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

export const TOUR_MOBILE_NAV_EVENT = "ctf-tour-mobile-nav";
export const TOUR_ACCOUNT_MENU_EVENT = "ctf-tour-account-menu";
export const TOUR_ADMIN_SETTINGS_EVENT = "ctf-tour-admin-settings";

export function emptyTourState(): StoredTourState {
  return {
    completed: false,
    dismissed: false,
    started: false,
    last_step: 0,
    updated_at: null,
    completed_at: null,
  };
}

export function normalizeSegments(step: TourStep): TourSegment[] {
  if (step.segments && step.segments.length > 0) {
    return step.segments.map((segment) => ({
      ...segment,
      route: segment.route ?? step.route,
      openAccountMenu: segment.openAccountMenu ?? step.openAccountMenu,
      openMobileNav: segment.openMobileNav ?? step.openMobileNav,
      openAdminSettings: segment.openAdminSettings ?? step.openAdminSettings,
    }));
  }
  return [
    {
      route: step.route,
      target: step.target ?? "",
      title: step.title,
      body: step.body,
      instruction: step.instruction,
      openAccountMenu: step.openAccountMenu,
      openMobileNav: step.openMobileNav,
      openAdminSettings: step.openAdminSettings,
    },
  ];
}

export function accountCategoryTourRole(session: {
  is_administrator?: boolean;
  user: { account_category?: string };
} | null): TourRole | null {
  if (!session) return null;
  if (session.is_administrator || session.user.account_category === "ADMINISTRATOR") return "admin";
  if (session.user.account_category === "GUEST") return "guest";
  return "competitor";
}
