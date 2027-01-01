import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import houseIcon from "@iconify-icons/lucide/house";
import usersIcon from "@iconify-icons/lucide/users";
import flagIcon from "@iconify-icons/lucide/flag";
import trophyIcon from "@iconify-icons/lucide/trophy";
import ticketIcon from "@iconify-icons/lucide/ticket";
import awardIcon from "@iconify-icons/lucide/award";
import megaphoneIcon from "@iconify-icons/lucide/megaphone";
import settingsIcon from "@iconify-icons/lucide/settings";
import buildingIcon from "@iconify-icons/lucide/building-2";
import cogIcon from "@iconify-icons/lucide/cog";
import shieldIcon from "@iconify-icons/lucide/shield";
import scrollTextIcon from "@iconify-icons/lucide/scroll-text";
import barChartIcon from "@iconify-icons/lucide/bar-chart-3";
import calendarIcon from "@iconify-icons/lucide/calendar-days";
import userRoundIcon from "@iconify-icons/lucide/user-round";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import logOutIcon from "@iconify-icons/lucide/log-out";
import menuIcon from "@iconify-icons/lucide/menu";
import xIcon from "@iconify-icons/lucide/x";
import chevronLeftIcon from "@iconify-icons/lucide/chevron-left";
import chevronRightIcon from "@iconify-icons/lucide/chevron-right";
import panelLeftCloseIcon from "@iconify-icons/lucide/panel-left-close";
import panelLeftOpenIcon from "@iconify-icons/lucide/panel-left-open";
import searchIcon from "@iconify-icons/lucide/search";
import bellIcon from "@iconify-icons/lucide/bell";
import circleHelpIcon from "@iconify-icons/lucide/circle-help";
import {
  DIGITAL_CLUB_GIRAFFE_HEIGHT,
  DIGITAL_CLUB_GIRAFFE_MARK,
  DIGITAL_CLUB_GIRAFFE_WIDTH,
  DIGITAL_CLUB_LOGO_HEIGHT,
  DIGITAL_CLUB_LOGO_TRANSPARENT,
  DIGITAL_CLUB_LOGO_WIDTH,
} from "../brand";
import LogoReveal from "./LogoReveal";
import ParticipantAvatar from "./ParticipantAvatar";
import { logoutExitDelay, markLogoutReturn } from "./transitionTiming";
import { DIGITAL_CLUB_URL } from "../siteLinks";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useOptionalNotifications } from "../notifications/NotificationContext";
import { useGuidedTour } from "../tour/GuidedTourContext";
import { TOUR_ACCOUNT_MENU_EVENT, TOUR_ADMIN_SETTINGS_EVENT, TOUR_MOBILE_NAV_EVENT } from "../tour/types";

const STORAGE_KEY = "kiut-admin-sidebar-collapsed";

type NavItem = { to: string; label: string; icon: unknown; end?: boolean; match?: string[] };

const PRIMARY_NAV: NavItem[] = [
  { to: "/admin", label: "Dashboard", icon: houseIcon, end: true, match: ["/admin"] },
  { to: "/admin/users", label: "Participants", icon: usersIcon, match: ["/admin/users", "/admin/registrations"] },
  { to: "/admin/challenges", label: "Challenges", icon: flagIcon, match: ["/admin/challenges"] },
  { to: "/admin/scoring", label: "Leaderboard & Scoring", icon: trophyIcon, match: ["/admin/scoring"] },
  { to: "/admin/tickets", label: "Tickets & Check-in", icon: ticketIcon, match: ["/admin/tickets"] },
  { to: "/admin/certificates", label: "Certificates", icon: awardIcon, match: ["/admin/certificates"] },
  { to: "/admin/announcements", label: "Announcements", icon: megaphoneIcon, match: ["/admin/announcements"] },
];

const ADMIN_TOOLS: NavItem[] = [
  { to: "/admin/universities", label: "Universities", icon: buildingIcon },
  { to: "/admin/events", label: "Events", icon: calendarIcon },
  { to: "/admin/settings", label: "Competition Settings", icon: cogIcon },
  { to: "/admin/accounts", label: "Admin Accounts & Permissions", icon: shieldIcon },
  { to: "/admin/audit", label: "Audit Logs", icon: scrollTextIcon },
  { to: "/admin/reports", label: "Reports & Exports", icon: barChartIcon },
  { to: "/admin/account", label: "Account Settings", icon: userRoundIcon },
];

function itemActive(item: NavItem, pathname: string) {
  if (item.end) return pathname === item.to;
  return (item.match ?? [item.to]).some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function titleForPath(pathname: string) {
  const map: Record<string, string> = {
    "/admin": "Dashboard",
    "/admin/users": "Participants",
    "/admin/registrations": "Participants",
    "/admin/challenges": "Challenges",
    "/admin/scoring": "Leaderboard & Scoring",
    "/admin/tickets": "Tickets & Check-in",
    "/admin/certificates": "Certificates",
    "/admin/announcements": "Announcements",
    "/admin/universities": "Universities",
    "/admin/events": "Events",
    "/admin/settings": "Competition Settings",
    "/admin/accounts": "Admin Accounts & Permissions",
    "/admin/audit": "Audit Logs",
    "/admin/reports": "Reports & Exports",
    "/admin/search": "Global Search",
    "/admin/account": "Account Settings",
  };
  if (pathname.startsWith("/admin/users/")) return "Participant detail";
  if (pathname.startsWith("/admin/registrations/")) return "Application detail";
  if (pathname.startsWith("/admin/challenges/")) return "Challenge detail";
  if (pathname === "/admin/events/new") return "Create event";
  if (pathname.startsWith("/admin/events/") && pathname.endsWith("/edit")) return "Edit event";
  if (pathname.startsWith("/admin/events/")) return "Event detail";
  return map[pathname] ?? "Administration";
}

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [logoutPhase, setLogoutPhase] = useState<"idle" | "exiting" | "revealing">("idle");
  const drawerRef = useRef<HTMLElement | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const { session, logout } = useAuth();
  const guidedTour = useGuidedTour();
  const notificationState = useOptionalNotifications();
  const unreadCount = notificationState?.unreadCount ?? 0;
  const unreadBadge = unreadCount > 99 ? "99+" : String(unreadCount);

  const title = useMemo(() => titleForPath(location.pathname), [location.pathname]);
  const fullName = session?.user.full_name || session?.user.display_name || session?.user.username || "Administrator";
  const email = session?.user.email ?? "";
  const roleLabel = session?.roles?.length ? session.roles.join(", ") : "Administrator";
  const mfaLabel = session?.mfa_verified ? " · MFA verified" : "";
  const settingsActive = ADMIN_TOOLS.some((item) => itemActive(item, location.pathname));

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // The sidebar state still applies for this visit.
    }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setSettingsOpen(false);
    setAccountOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const onMobileNav = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setMobileOpen(detail.open);
    };
    const onAccountMenu = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setAccountOpen(detail.open);
    };
    const onAdminSettings = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setSettingsOpen(detail.open);
    };
    window.addEventListener(TOUR_MOBILE_NAV_EVENT, onMobileNav);
    window.addEventListener(TOUR_ACCOUNT_MENU_EVENT, onAccountMenu);
    window.addEventListener(TOUR_ADMIN_SETTINGS_EVENT, onAdminSettings);
    return () => {
      window.removeEventListener(TOUR_MOBILE_NAV_EVENT, onMobileNav);
      window.removeEventListener(TOUR_ACCOUNT_MENU_EVENT, onAccountMenu);
      window.removeEventListener(TOUR_ADMIN_SETTINGS_EVENT, onAdminSettings);
    };
  }, []);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previous = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const focusables = () => {
      const node = drawerRef.current;
      if (!node) return [] as HTMLElement[];
      return Array.from(
        node.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.offsetParent !== null);
    };

    const frame = window.requestAnimationFrame(() => {
      const items = focusables();
      (items[0] ?? drawerRef.current)?.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest(".guided-tour-root")) return;
      if (event.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previous && document.contains(previous)) previous.focus();
    };
  }, [mobileOpen]);

  useEffect(() => {
    if (!settingsOpen) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".guided-tour-root, .guided-tour-welcome-layer")) return;
      if (target?.closest("[data-admin-settings-root]")) return;
      setSettingsOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSettingsOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!accountOpen) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (target instanceof Element && target.closest(".guided-tour-root, .guided-tour-welcome-layer")) return;
      if (target && accountRef.current?.contains(target)) return;
      setAccountOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [accountOpen]);

  const submitSearch = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const value = query.trim();
      if (!value) return;
      setMobileOpen(false);
      navigate(`/admin/search?q=${encodeURIComponent(value)}`);
    },
    [navigate, query],
  );

  function toggleCollapsed() {
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(STORAGE_KEY, next ? "1" : "0");
      } catch {
        // The sidebar state still applies for this visit.
      }
      return next;
    });
  }

  function handleLogout() {
    if (logoutPhase !== "idle") return;
    setAccountOpen(false);
    setSettingsOpen(false);
    setMobileOpen(false);
    setLogoutPhase("exiting");
    window.setTimeout(() => {
      setLogoutPhase("revealing");
      void api.logout().catch(() => undefined);
    }, logoutExitDelay());
  }

  function finishLogout() {
    markLogoutReturn();
    void logout().finally(() => {
      setLogoutPhase("idle");
      navigate("/login", { replace: true });
    });
  }

  const adminNavTourKey = (to: string) => {
    const map: Record<string, string> = {
      "/admin": "dashboard",
      "/admin/users": "participants",
      "/admin/challenges": "challenges",
      "/admin/scoring": "scoring",
      "/admin/tickets": "tickets",
      "/admin/certificates": "certificates",
      "/admin/announcements": "announcements",
    };
    return map[to] ?? "item";
  };

  const adminToolTourKey = (to: string) => {
    const map: Record<string, string> = {
      "/admin/universities": "universities",
      "/admin/events": "events",
      "/admin/settings": "settings",
      "/admin/accounts": "accounts",
      "/admin/audit": "audit",
      "/admin/reports": "reports",
      "/admin/account": "account",
    };
    return map[to] ?? "item";
  };

  const navLinks = (isCollapsed: boolean, onNavigate?: () => void) =>
    PRIMARY_NAV.map((item) => (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        onClick={onNavigate}
        title={isCollapsed ? item.label : undefined}
        aria-label={isCollapsed ? item.label : undefined}
        data-tooltip={isCollapsed ? item.label : undefined}
        data-tour={`admin-sidebar-${adminNavTourKey(item.to)}`}
        className={`ctf-nav-item${itemActive(item, location.pathname) ? " active" : ""}`}
      >
        <Icon icon={item.icon as never} className="ctf-nav-icon" width={20} height={20} aria-hidden="true" />
        <span className="ctf-nav-label">{item.label}</span>
      </NavLink>
    ));

  const settingsPanel = (inDrawer: boolean) =>
    settingsOpen ? (
      <nav
        className={`admin-settings-panel${inDrawer ? " is-drawer" : ""}`}
        aria-label="Administration settings"
      >
        <p className="admin-settings-title">Administration</p>
        {ADMIN_TOOLS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={() => setSettingsOpen(false)}
            data-tour={`admin-sidebar-${adminToolTourKey(item.to)}`}
            className={({ isActive }) => `ctf-account-link admin-settings-link${isActive || itemActive(item, location.pathname) ? " active" : ""}`}
          >
            <Icon icon={item.icon as never} width={17} height={17} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
    ) : null;

  const bottomActions = (isCollapsed: boolean, inDrawer = false) => {
    const labelVisible = inDrawer || !isCollapsed;
    return (
      <div className="ctf-rail-block ctf-rail-bottom ctf-drawer-bottom" data-admin-settings-root>
        <div className="admin-rail-bottom-actions">
          <button
            type="button"
            className={`ctf-settings-link admin-settings-trigger${settingsActive ? " active" : ""}`}
            onClick={() => setSettingsOpen((open) => !open)}
            aria-expanded={settingsOpen}
            aria-haspopup="true"
            title={!labelVisible ? "Settings" : undefined}
            aria-label={!labelVisible ? "Settings" : undefined}
            data-tooltip={!labelVisible ? "Settings" : undefined}
            data-tour="admin-settings-trigger"
          >
            <Icon icon={settingsIcon} className="ctf-nav-icon" width={20} height={20} aria-hidden="true" />
            <span className="ctf-nav-label">Settings</span>
            {labelVisible && (
              <Icon
                icon={(settingsOpen ? chevronLeftIcon : chevronRightIcon) as never}
                className="admin-settings-chevron"
                width={16}
                height={16}
                aria-hidden="true"
              />
            )}
          </button>
          <button
            type="button"
            className="ctf-settings-link admin-logout-link"
            onClick={handleLogout}
            title={!labelVisible ? "Log out" : undefined}
            aria-label={!labelVisible ? "Log out" : undefined}
            data-tooltip={!labelVisible ? "Log out" : undefined}
            data-tour="admin-sidebar-logout"
          >
            <Icon icon={logOutIcon} className="ctf-nav-icon" width={20} height={20} aria-hidden="true" />
            <span className="ctf-nav-label">Log out</span>
          </button>
        </div>
        {settingsPanel(inDrawer)}
      </div>
    );
  };

  const participantTabs = (() => {
    const onUsers = location.pathname === "/admin/users";
    const onRegistrations = location.pathname === "/admin/registrations";
    if (!onUsers && !onRegistrations) return null;
    const params = new URLSearchParams(location.search);
    const category = params.get("category") ?? "";
    const status = params.get("status") ?? "";
    const tabs = [
      { to: "/admin/users", label: "All Users", active: onUsers && category !== "COMPETITOR" && category !== "GUEST" },
      { to: "/admin/users?category=COMPETITOR", label: "Competitors", active: onUsers && category === "COMPETITOR" },
      { to: "/admin/users?category=GUEST", label: "Guests", active: onUsers && category === "GUEST" },
      {
        to: "/admin/registrations?status=SUBMITTED",
        label: "Applications",
        active: onRegistrations && status === "SUBMITTED",
      },
      { to: "/admin/registrations", label: "Registrations", active: onRegistrations && status !== "SUBMITTED" },
    ];
    return (
      <nav className="admin-participant-tabs" aria-label="Participants sections">
        {tabs.map((tab) => (
          <Link
            key={tab.to}
            to={tab.to}
            className={`admin-participant-tab${tab.active ? " active" : ""}`}
            aria-current={tab.active ? "page" : undefined}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    );
  })();

  const brandMarkup = (compact: boolean, onNavigate?: () => void) => (
    <Link
      to="/admin"
      className="ctf-rail-brand-link"
      aria-label="KIUT Digital Club administration"
      title={onNavigate ? undefined : compact ? "KIUT Digital Club administration" : undefined}
      onClick={onNavigate}
    >
      <div className="ctf-rail-brand-mark" aria-hidden="true">
        <img
          className="ctf-logo-full"
          src={DIGITAL_CLUB_LOGO_TRANSPARENT}
          alt=""
          width={DIGITAL_CLUB_LOGO_WIDTH}
          height={DIGITAL_CLUB_LOGO_HEIGHT}
        />
        <img
          className="ctf-logo-compact"
          src={DIGITAL_CLUB_GIRAFFE_MARK}
          alt=""
          width={DIGITAL_CLUB_GIRAFFE_WIDTH}
          height={DIGITAL_CLUB_GIRAFFE_HEIGHT}
        />
      </div>
      <span className="ctf-rail-brand-text">
        <strong>KIUT Digital Club</strong>
        <small>Administration</small>
      </span>
    </Link>
  );

  return (
    <div
      className={`ctf-app admin-shell${collapsed ? " is-collapsed" : ""}${logoutPhase !== "idle" ? " is-logging-out" : ""}`}
    >
      <aside className="ctf-app-rail" id="admin-sidebar-navigation" aria-label="Administration navigation" data-tour="admin-sidebar">
        <div className="ctf-rail-block ctf-rail-brand">
          {brandMarkup(collapsed)}
          <button
            type="button"
            className="ctf-rail-collapse"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="admin-sidebar-navigation"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            data-tooltip={collapsed ? "Expand sidebar" : undefined}
            data-tour="admin-sidebar-collapse"
            onClick={toggleCollapsed}
          >
            <Icon
              icon={(collapsed ? panelLeftOpenIcon : panelLeftCloseIcon) as never}
              width={18}
              height={18}
              aria-hidden="true"
            />
          </button>
        </div>

        <div className="ctf-rail-center">
          <nav className="ctf-rail-block ctf-rail-nav" aria-label="Administration primary navigation">
            {navLinks(collapsed)}
          </nav>
        </div>

        {bottomActions(collapsed)}
      </aside>

      {mobileOpen && (
        <div className="ctf-drawer-layer">
          <button
            type="button"
            className="ctf-drawer-backdrop"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
          <aside
            ref={drawerRef}
            className="ctf-drawer admin-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Administration navigation"
            tabIndex={-1}
            data-tour="admin-sidebar"
          >
            <div className="ctf-rail-block ctf-rail-brand">
              {brandMarkup(false, () => setMobileOpen(false))}
              <button
                type="button"
                className="ctf-drawer-close"
                aria-label="Close navigation"
                onClick={() => setMobileOpen(false)}
              >
                <Icon icon={xIcon as never} width={19} height={19} aria-hidden="true" />
              </button>
            </div>
            <div className="ctf-drawer-nav">
              <nav className="ctf-rail-block ctf-rail-nav" aria-label="Mobile administration navigation">
                {navLinks(false, () => setMobileOpen(false))}
              </nav>
            </div>
            {bottomActions(false, true)}
          </aside>
        </div>
      )}

      <div className="ctf-app-body">
        <div className="ctf-app-topbar-wrap">
          <header className="ctf-app-topbar">
            <div className="ctf-rail-block ctf-topbar-title">
              <button
                type="button"
                className="ctf-topbar-menu"
                aria-label="Open navigation"
                aria-expanded={mobileOpen}
                onClick={() => setMobileOpen(true)}
              >
                <Icon icon={menuIcon as never} width={19} height={19} aria-hidden="true" />
              </button>
              <div className="ctf-history-nav">
                <button type="button" aria-label="Go back" title="Go back" onClick={() => navigate(-1)}>
                  <Icon icon={chevronLeftIcon as never} width={19} height={19} aria-hidden="true" />
                </button>
                <button type="button" aria-label="Go forward" title="Go forward" onClick={() => navigate(1)}>
                  <Icon icon={chevronRightIcon as never} width={19} height={19} aria-hidden="true" />
                </button>
              </div>
              <p>{title}</p>
            </div>

            <form
              className="ctf-rail-block ctf-topbar-search admin-topbar-search"
              role="search"
              onSubmit={submitSearch}
            >
              <Icon icon={searchIcon as never} width={18} height={18} aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search users, tickets, challenges…"
                aria-label="Global search"
              />
            </form>

            <Link
              to="/admin/announcements"
              className="ctf-rail-block ctf-topbar-round ctf-topbar-bell"
              aria-label="Notifications"
              title="Notifications"
              data-tour="admin-topbar-notifications"
            >
              <Icon icon={bellIcon as never} width={20} height={20} aria-hidden="true" />
              {unreadCount > 0 && (
                <span className="ctf-notification-badge" aria-hidden="true" data-unread={unreadCount}>
                  {unreadBadge}
                </span>
              )}
            </Link>

            <div className="ctf-account-wrap" ref={accountRef}>
              <button
                type="button"
                className="ctf-account-trigger"
                aria-label="Profile menu"
                title="Profile menu"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                data-tour="admin-account-trigger"
                onClick={() => setAccountOpen((open) => !open)}
              >
                <ParticipantAvatar name={fullName} src={session?.user.avatar_url} variant={session?.user.avatar_variant} size="sm" />
              </button>
              {accountOpen && (
                <div className="ctf-account-menu" role="menu" data-tour="admin-account-menu">
                  <div className="ctf-account-meta">
                    <strong>{fullName}</strong>
                    {email && <span>{email}</span>}
                    <small>
                      {roleLabel}
                      {mfaLabel}
                    </small>
                  </div>
                  <Link
                    to="/admin/settings"
                    role="menuitem"
                    className="ctf-account-link"
                    onClick={() => setAccountOpen(false)}
                  >
                    <Icon icon={settingsIcon as never} width={16} height={16} aria-hidden="true" />
                    <span>Administration settings</span>
                  </Link>
                  <Link
                    to="/admin/account"
                    role="menuitem"
                    className="ctf-account-link"
                    onClick={() => setAccountOpen(false)}
                  >
                    <Icon icon={userRoundIcon as never} width={16} height={16} aria-hidden="true" />
                    <span>Account settings</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctf-account-link"
                    data-tour="admin-account-help"
                    onClick={() => {
                      setAccountOpen(false);
                      guidedTour.openHelp();
                    }}
                  >
                    <Icon icon={circleHelpIcon as never} width={16} height={16} aria-hidden="true" />
                    <span>Help &amp; walkthrough</span>
                  </button>
                  <a href={DIGITAL_CLUB_URL} role="menuitem" className="ctf-account-link">
                    <Icon icon={externalLinkIcon as never} width={16} height={16} aria-hidden="true" />
                    <span>Digital Club website</span>
                  </a>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctf-account-link ctf-account-signout"
                    data-tour="admin-account-logout"
                    onClick={handleLogout}
                  >
                    <Icon icon={logOutIcon as never} width={16} height={16} aria-hidden="true" />
                    <span>Log out</span>
                  </button>
                </div>
              )}
            </div>
          </header>
        </div>

        <main id="main" className="ctf-app-main">
          <div className="ctf-app-content">
            {participantTabs}
            <div className="admin-content-transition" key={`${location.pathname}${location.search}`}>
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      {logoutPhase === "revealing" &&
        createPortal(<LogoReveal variant="logout" onDone={finishLogout} />, document.body)}
    </div>
  );
}

export function AdminPageFrame({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
