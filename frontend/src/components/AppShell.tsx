import { createPortal } from "react-dom";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Icon } from "@iconify/react";
import houseIcon from "@iconify-icons/lucide/house";
import flagIcon from "@iconify-icons/lucide/flag";
import trophyIcon from "@iconify-icons/lucide/trophy";
import ticketIcon from "@iconify-icons/lucide/ticket";
import awardIcon from "@iconify-icons/lucide/award";
import settingsIcon from "@iconify-icons/lucide/settings";
import bellIcon from "@iconify-icons/lucide/bell";
import volume2Icon from "@iconify-icons/lucide/volume-2";
import volumeXIcon from "@iconify-icons/lucide/volume-x";
import searchIcon from "@iconify-icons/lucide/search";
import chevronLeftIcon from "@iconify-icons/lucide/chevron-left";
import chevronRightIcon from "@iconify-icons/lucide/chevron-right";
import panelLeftCloseIcon from "@iconify-icons/lucide/panel-left-close";
import panelLeftOpenIcon from "@iconify-icons/lucide/panel-left-open";
import menuIcon from "@iconify-icons/lucide/menu";
import xIcon from "@iconify-icons/lucide/x";
import logOutIcon from "@iconify-icons/lucide/log-out";
import userRoundIcon from "@iconify-icons/lucide/user-round";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import circleHelpIcon from "@iconify-icons/lucide/circle-help";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useGuidedTour } from "../tour/GuidedTourContext";
import { TOUR_ACCOUNT_MENU_EVENT, TOUR_MOBILE_NAV_EVENT } from "../tour/types";
import LogoReveal from "./LogoReveal";
import { logoutExitDelay, markLogoutReturn } from "./transitionTiming";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import {
  DIGITAL_CLUB_GIRAFFE_HEIGHT,
  DIGITAL_CLUB_GIRAFFE_MARK,
  DIGITAL_CLUB_GIRAFFE_WIDTH,
  DIGITAL_CLUB_LOGO_HEIGHT,
  DIGITAL_CLUB_LOGO_TRANSPARENT,
  DIGITAL_CLUB_LOGO_WIDTH,
} from "../brand";
import { useOptionalNotifications } from "../notifications/NotificationContext";
import GlobalSearch from "./GlobalSearch";
import ParticipantAvatar from "./ParticipantAvatar";

const DIGITAL_CLUB_URL =
  (import.meta.env.VITE_DIGITAL_CLUB_URL as string | undefined) ?? "https://digitalclubwebmcp.vercel.app/";
const SIDEBAR_STORAGE_KEY = "kiut-ctf-sidebar-collapsed";

type IconProps = { className?: string };

function ShellIcon({ icon, className, size = 20 }: { icon: unknown; className?: string; size?: number }) {
  return <Icon icon={icon as never} className={className} width={size} height={size} aria-hidden="true" />;
}

function HomeIcon({ className }: IconProps) {
  return <ShellIcon icon={houseIcon} className={className} />;
}

function FlagIcon({ className }: IconProps) {
  return <ShellIcon icon={flagIcon} className={className} />;
}

function TrophyIcon({ className }: IconProps) {
  return <ShellIcon icon={trophyIcon} className={className} />;
}

function BellIcon({ className }: IconProps) {
  return <ShellIcon icon={bellIcon} className={className} />;
}

function CertificateIcon({ className }: IconProps) {
  return <ShellIcon icon={awardIcon} className={className} />;
}

function TicketIcon({ className }: IconProps) {
  return <ShellIcon icon={ticketIcon} className={className} />;
}

function SettingsIcon({ className }: IconProps) {
  return <ShellIcon icon={settingsIcon} className={className} />;
}

function SearchIcon({ className }: IconProps) {
  return <ShellIcon icon={searchIcon} className={className} size={18} />;
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return <ShellIcon icon={direction === "left" ? chevronLeftIcon : chevronRightIcon} size={19} />;
}

function SidebarIcon({ collapsed }: { collapsed: boolean }) {
  return <ShellIcon icon={collapsed ? panelLeftOpenIcon : panelLeftCloseIcon} size={18} />;
}

function MenuIcon({ open }: { open: boolean }) {
  return <ShellIcon icon={open ? xIcon : menuIcon} size={19} />;
}

type NavItem = {
  to: string;
  label: string;
  icon: ({ className }: IconProps) => ReactNode;
  end?: boolean;
  match?: string[];
};

function navItems(): NavItem[] {
  return [
    { to: "/", label: "Home", icon: HomeIcon, end: true, match: ["/"] },
    { to: "/challenges", label: "Challenges", icon: FlagIcon, match: ["/challenges", "/competition", "/events"] },
    { to: "/leaderboard", label: "Leaderboard", icon: TrophyIcon, match: ["/leaderboard"] },
    { to: "/tickets", label: "Tickets", icon: TicketIcon, match: ["/tickets", "/ticket"] },
    { to: "/certificates", label: "Certificates", icon: CertificateIcon, match: ["/certificates"] },
  ];
}

const SETTINGS_ITEM: NavItem = {
  to: "/settings",
  label: "Settings",
  icon: SettingsIcon,
  match: ["/settings"],
};

const TOUR_NAV_KEYS: Record<string, string> = {
  "/": "home",
  "/challenges": "challenges",
  "/leaderboard": "leaderboard",
  "/tickets": "tickets",
  "/certificates": "certificates",
  "/settings": "settings",
};

function itemActive(item: NavItem, pathname: string) {
  if (item.end) return pathname === item.to;
  return (item.match ?? [item.to]).some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function pageTitle(pathname: string) {
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/challenges") || pathname.startsWith("/competition")) return "Challenges";
  if (pathname.startsWith("/events/")) return "Workspace";
  if (pathname.startsWith("/leaderboard")) return "Leaderboard";
  if (pathname.startsWith("/participants/")) return "Participant profile";
  if (pathname.startsWith("/applications")) return "Applications";
  if (pathname.startsWith("/notifications")) return "Notifications";
  if (pathname.startsWith("/announcements")) return "Announcements";
  if (pathname.startsWith("/settings")) return "Settings";
  if (pathname.startsWith("/certificates")) return "Certificates";
  if (pathname.startsWith("/tickets") || pathname.startsWith("/ticket")) return "Tickets";
  if (pathname.startsWith("/admin")) return "Admin";
  if (pathname.startsWith("/checkin")) return "Check-in";
  return "Cyber CTF";
}

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export default function AppShell({ children }: { children: ReactNode }) {
    const { session, logout } = useAuth();
  const guidedTour = useGuidedTour();
  const notificationState = useOptionalNotifications();
  const unreadCount = notificationState?.unreadCount ?? 0;
  const unreadBadge = unreadCount > 99 ? "99+" : String(unreadCount);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [logoutPhase, setLogoutPhase] = useState<"idle" | "exiting" | "revealing">("idle");
  const accountRef = useRef<HTMLDivElement | null>(null);

  const items = navItems();
  const title = pageTitle(pathname);
  const fullName = session?.user.full_name || session?.user.display_name || session?.user.username || "Account";
  const email = session?.user.email ?? "";
  const username = session?.user.username ?? "";
  const roleLabel =
    session?.user.account_category === "ADMINISTRATOR"
      ? "Administrator"
      : session?.user.account_category === "GUEST"
        ? "Attendee"
        : "Competitor";
  const tourPrefix = session?.is_administrator
    ? "admin"
    : session?.user.account_category === "GUEST"
      ? "guest"
      : "competitor";

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // The sidebar state still applies for this visit.
    }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
    setAccountOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onMobileNav = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setMobileOpen(detail.open);
    };
    const onAccountMenu = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setAccountOpen(detail.open);
    };
    window.addEventListener(TOUR_MOBILE_NAV_EVENT, onMobileNav);
    window.addEventListener(TOUR_ACCOUNT_MENU_EVENT, onAccountMenu);
    return () => {
      window.removeEventListener(TOUR_MOBILE_NAV_EVENT, onMobileNav);
      window.removeEventListener(TOUR_ACCOUNT_MENU_EVENT, onAccountMenu);
    };
  }, []);

  useEffect(() => {
    if (mobileOpen) {
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") setMobileOpen(false);
      };
      document.addEventListener("keydown", onKeyDown);
      return () => document.removeEventListener("keydown", onKeyDown);
    }
    return undefined;
  }, [mobileOpen]);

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

  function handleLogout() {
    if (logoutPhase !== "idle") return;
    setAccountOpen(false);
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

  function toggleCollapsed() {
    setCollapsed((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // The sidebar state still applies for this visit.
      }
      return next;
    });
  }

  const navLinks = (isCollapsed: boolean, onNavigate?: () => void) =>
    items.map((item) => {
      const Icon = item.icon;
      return (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          title={isCollapsed ? item.label : undefined}
          aria-label={isCollapsed ? item.label : undefined}
          data-tooltip={isCollapsed ? item.label : undefined}
          data-tour={`${tourPrefix}-sidebar-${TOUR_NAV_KEYS[item.to] ?? "item"}`}
          className={`ctf-nav-item${itemActive(item, pathname) ? " active" : ""}`}
        >
          <Icon className="ctf-nav-icon" />
          <span>{item.label}</span>
        </NavLink>
      );
    });

  const settingsLink = (isCollapsed: boolean, onNavigate?: () => void) => {
    const Icon = SETTINGS_ITEM.icon;
    return (
      <NavLink
        to={SETTINGS_ITEM.to}
        onClick={onNavigate}
        title={isCollapsed ? SETTINGS_ITEM.label : undefined}
        aria-label={isCollapsed ? SETTINGS_ITEM.label : undefined}
        data-tooltip={isCollapsed ? SETTINGS_ITEM.label : undefined}
        data-tour={`${tourPrefix}-sidebar-settings`}
        className={`ctf-settings-link${itemActive(SETTINGS_ITEM, pathname) ? " active" : ""}`}
      >
        <Icon className="ctf-nav-icon" />
        <span>{SETTINGS_ITEM.label}</span>
      </NavLink>
    );
  };

  return (
    <div className={`ctf-app${collapsed ? " is-collapsed" : ""}${logoutPhase !== "idle" ? " is-logging-out" : ""}`}>
      <aside className="ctf-app-rail" id="sidebar-navigation" aria-label="Cyber CTF navigation" data-tour={`${tourPrefix}-sidebar`}>
        <div className="ctf-rail-block ctf-rail-brand">
          <Link to="/" className="ctf-rail-brand-link" aria-label="Cyber CTF dashboard" title={collapsed ? "Cyber CTF dashboard" : undefined}>
            {collapsed ? (
              <img
                src={DIGITAL_CLUB_GIRAFFE_MARK}
                alt=""
                width={DIGITAL_CLUB_GIRAFFE_WIDTH}
                height={DIGITAL_CLUB_GIRAFFE_HEIGHT}
              />
            ) : (
              <img src={DIGITAL_CLUB_LOGO_TRANSPARENT} alt="" width={DIGITAL_CLUB_LOGO_WIDTH} height={DIGITAL_CLUB_LOGO_HEIGHT} />
            )}
            <span>
              <strong>KIUT Digital Club</strong>
              <small>Cyber CTF</small>
            </span>
          </Link>
          <button
            type="button"
            className="ctf-rail-collapse"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            aria-expanded={!collapsed}
            aria-controls="sidebar-navigation"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            data-tooltip={collapsed ? "Expand sidebar" : undefined}
            data-tour={`${tourPrefix}-sidebar-collapse`}
            onClick={toggleCollapsed}
          >
            <SidebarIcon collapsed={collapsed} />
          </button>
        </div>

        <div className="ctf-rail-center">
          <nav className="ctf-rail-block ctf-rail-nav" aria-label="Dashboard navigation">
            {navLinks(collapsed)}
          </nav>
        </div>

        <div className="ctf-rail-block ctf-rail-bottom">
          {settingsLink(collapsed)}
        </div>
      </aside>

      {mobileOpen && (
        <div className="ctf-drawer-layer">
          <button type="button" className="ctf-drawer-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />
          <aside className="ctf-drawer" role="dialog" aria-modal="true" aria-label="Cyber CTF navigation" data-tour={`${tourPrefix}-sidebar`}>
            <div className="ctf-rail-block ctf-rail-brand">
              <Link to="/" className="ctf-rail-brand-link" onClick={() => setMobileOpen(false)}>
                <img src={DIGITAL_CLUB_LOGO_TRANSPARENT} alt="" width={DIGITAL_CLUB_LOGO_WIDTH} height={DIGITAL_CLUB_LOGO_HEIGHT} />
                <span>
                  <strong>KIUT Digital Club</strong>
                  <small>Cyber CTF</small>
                </span>
              </Link>
              <button type="button" className="ctf-drawer-close" aria-label="Close navigation" onClick={() => setMobileOpen(false)}>
                <MenuIcon open />
              </button>
            </div>
            <div className="ctf-drawer-nav">
              <nav className="ctf-rail-block ctf-rail-nav" aria-label="Mobile dashboard navigation">
                {navLinks(false, () => setMobileOpen(false))}
              </nav>
            </div>
            <div className="ctf-rail-block ctf-rail-bottom ctf-drawer-bottom">
              {settingsLink(false, () => setMobileOpen(false))}
            </div>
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
                <MenuIcon open={false} />
              </button>
              <div className="ctf-history-nav">
                <button type="button" aria-label="Go back" title="Go back" onClick={() => navigate(-1)}>
                  <ChevronIcon direction="left" />
                </button>
                <button type="button" aria-label="Go forward" title="Go forward" onClick={() => navigate(1)}>
                  <ChevronIcon direction="right" />
                </button>
              </div>
              <p>{title}</p>
            </div>

            <button
              type="button"
              className="ctf-rail-block ctf-topbar-search"
              aria-label="Search"
              title="Search pages and participants"
              onClick={() => setSearchOpen(true)}
            >
              <SearchIcon />
              <span>Search pages and participants</span>
            </button>

            {notificationState && (
              <button
                type="button"
                className={`ctf-rail-block ctf-topbar-round ctf-topbar-sound${notificationState.settings.sound_enabled ? " is-on" : ""}`}
                aria-label={notificationState.settings.sound_enabled ? "Mute live announcement sounds" : "Enable live announcement sounds"}
                aria-pressed={notificationState.settings.sound_enabled}
                title={`Live announcement sounds: ${notificationState.settings.sound_enabled ? "on" : "off"}`}
                data-tour={`${tourPrefix}-topbar-sound`}
                onClick={() => {
                  void notificationState
                    .updateSettings({ sound_enabled: !notificationState.settings.sound_enabled })
                    .catch(() => undefined);
                }}
              >
                <ShellIcon icon={notificationState.settings.sound_enabled ? volume2Icon : volumeXIcon} size={18} />
              </button>
            )}

            <Link to="/notifications" className="ctf-rail-block ctf-topbar-round ctf-topbar-bell" aria-label="Notifications" title="Notifications" data-tour={`${tourPrefix}-topbar-notifications`}>
              <BellIcon />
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
                data-tour={`${tourPrefix}-account-trigger`}
                onClick={() => setAccountOpen((open) => !open)}
              >
                <ParticipantAvatar name={fullName} src={session?.user.avatar_url} variant={session?.user.avatar_variant} size="sm" />
              </button>
              {accountOpen && (
                <div className="ctf-account-menu" role="menu" data-tour={`${tourPrefix}-account-menu`}>
                  <div className="ctf-account-meta">
                    <strong>{fullName}</strong>
                    {email && <span>{email}</span>}
                    <small>{roleLabel}</small>
                  </div>
                  {username && (
                    <Link to={`/participants/${username}`} role="menuitem" className="ctf-account-link" onClick={() => setAccountOpen(false)}>
                      <ShellIcon icon={userRoundIcon} size={16} />
                      <span>Public profile</span>
                    </Link>
                  )}
                  <Link to="/settings" role="menuitem" className="ctf-account-link" data-tour={`${tourPrefix}-account-settings-link`} onClick={() => setAccountOpen(false)}>
                    <ShellIcon icon={settingsIcon} size={16} />
                    <span>Account settings</span>
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    className="ctf-account-link"
                    data-tour={`${tourPrefix}-account-help`}
                    onClick={() => {
                      setAccountOpen(false);
                      guidedTour.openHelp();
                    }}
                  >
                    <ShellIcon icon={circleHelpIcon} size={16} />
                    <span>Help &amp; walkthrough</span>
                  </button>
                  <a href={DIGITAL_CLUB_URL} role="menuitem" className="ctf-account-link">
                    <ShellIcon icon={externalLinkIcon} size={16} />
                    <span>Digital Club website</span>
                  </a>
                  <button type="button" role="menuitem" className="ctf-account-link ctf-account-signout" data-tour={`${tourPrefix}-account-logout`} onClick={() => void handleLogout()}>
                    <ShellIcon icon={logOutIcon} size={16} />
                    <span>Log out</span>
                  </button>
                </div>
              )}
            </div>
          </header>
        </div>

        <main id="main" className="ctf-app-main">
          <div className="ctf-app-content">{children}</div>
        </main>
      </div>

      <GlobalSearch open={searchOpen} session={session} onClose={() => setSearchOpen(false)} />
      {logoutPhase === "revealing" &&
        createPortal(<LogoReveal variant="logout" onDone={finishLogout} />, document.body)}
    </div>
  );
}
