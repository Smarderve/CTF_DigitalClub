import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import GlobalSearch from "./GlobalSearch";
import ParticipantAvatar from "./ParticipantAvatar";

const DIGITAL_CLUB_URL =
  (import.meta.env.VITE_DIGITAL_CLUB_URL as string | undefined) ?? "https://digitalclubwebmcp.vercel.app/";
const SIDEBAR_STORAGE_KEY = "kiut-ctf-sidebar-collapsed";

type IconProps = { className?: string };

function HomeIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 10.5 12 3.5l8.5 7" />
      <path d="M5.5 9.5v10h13v-10M9.5 19.5v-5.5h5v5.5" />
    </svg>
  );
}

function FlagIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5.5 21V4" />
      <path d="M5.5 5h11l-2 3.5 2 3.5h-11" />
      <path d="M3.5 21h5" />
    </svg>
  );
}

function TrophyIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 4h10v4.5a5 5 0 0 1-10 0z" />
      <path d="M7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3" />
      <path d="M12 13.5V17M8.5 20h7M9.5 17h5v3h-5z" />
    </svg>
  );
}

function BellIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 9.5a6 6 0 0 1 12 0c0 3.5 1.5 5 2 5.5H4c.5-.5 2-2 2-5.5Z" />
      <path d="M10 18.5a2.2 2.2 0 0 0 4 0" />
    </svg>
  );
}

function CertificateIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3.5h12v11H6z" />
      <path d="M9 7.5h6M9 10.5h4" />
      <circle cx="15.5" cy="16.5" r="2.5" />
      <path d="m14 19-1 3 2.5-1.5L18 22l-1-3" />
    </svg>
  );
}

function TicketIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 7.5h17v3a2 2 0 0 0 0 3v3h-17v-3a2 2 0 0 0 0-3z" />
      <path d="M14.5 7.5v9" strokeDasharray="2 2" />
    </svg>
  );
}

function SettingsIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19 13.5v-3l-2-.6a6 6 0 0 0-.6-1.4l1-1.8-2.1-2.1-1.8 1a6 6 0 0 0-1.4-.6L11.5 3h-3l-.6 2a6 6 0 0 0-1.4.6l-1.8-1L2.6 6.7l1 1.8A6 6 0 0 0 3 9.9l-2 .6v3l2 .6a6 6 0 0 0 .6 1.4l-1 1.8 2.1 2.1 1.8-1a6 6 0 0 0 1.4.6l.6 2h3l.6-2a6 6 0 0 0 1.4-.6l1.8 1 2.1-2.1-1-1.8a6 6 0 0 0 .6-1.4z" transform="translate(2 0) scale(0.83)" />
    </svg>
  );
}

function SearchIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 4.5 4.5" />
    </svg>
  );
}

function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {direction === "left" ? <path d="m14.5 6-6 6 6 6" /> : <path d="m9.5 6 6 6-6 6" />}
    </svg>
  );
}

function SidebarIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M9 4v16" />
      {collapsed ? <path d="m13 9 3 3-3 3" /> : <path d="m16 9-3 3 3 3" />}
    </svg>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return open ? (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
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
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsedPreference);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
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

  async function handleLogout() {
    await logout();
    setAccountOpen(false);
    setMobileOpen(false);
    navigate("/login", { replace: true });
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
        className={`ctf-settings-link${itemActive(SETTINGS_ITEM, pathname) ? " active" : ""}`}
      >
        <Icon className="ctf-nav-icon" />
        <span>{SETTINGS_ITEM.label}</span>
      </NavLink>
    );
  };

  return (
    <div className={`ctf-app${collapsed ? " is-collapsed" : ""}`}>
      <aside className="ctf-app-rail" id="sidebar-navigation" aria-label="Cyber CTF navigation">
        <div className="ctf-rail-block ctf-rail-brand">
          <Link to="/" className="ctf-rail-brand-link" aria-label="Cyber CTF dashboard" title={collapsed ? "Cyber CTF dashboard" : undefined}>
            <img src="/brand/kiut-digital-club-logo.png" alt="" width={960} height={633} />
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
          <aside className="ctf-drawer" role="dialog" aria-modal="true" aria-label="Cyber CTF navigation">
            <div className="ctf-rail-block ctf-rail-brand">
              <Link to="/" className="ctf-rail-brand-link" onClick={() => setMobileOpen(false)}>
                <img src="/brand/kiut-digital-club-logo.png" alt="" width={960} height={633} />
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

            <Link to="/notifications" className="ctf-rail-block ctf-topbar-round" aria-label="Notifications" title="Notifications">
              <BellIcon />
            </Link>

            <div className="ctf-account-wrap" ref={accountRef}>
              <button
                type="button"
                className="ctf-rail-block ctf-topbar-round ctf-account-trigger"
                aria-label="Profile menu"
                title="Profile menu"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((open) => !open)}
              >
                <ParticipantAvatar name={fullName} src={session?.user.avatar_url} size="sm" />
              </button>
              {accountOpen && (
                <div className="ctf-account-menu" role="menu">
                  <div className="ctf-account-meta">
                    <strong>{fullName}</strong>
                    {email && <span>{email}</span>}
                    <small>{roleLabel}</small>
                  </div>
                  {username && (
                    <Link to={`/participants/${username}`} role="menuitem" className="ctf-account-link" onClick={() => setAccountOpen(false)}>
                      Public profile
                    </Link>
                  )}
                  <Link to="/settings" role="menuitem" className="ctf-account-link" onClick={() => setAccountOpen(false)}>
                    Account settings
                  </Link>
                  <a href={DIGITAL_CLUB_URL} role="menuitem" className="ctf-account-link">
                    Digital Club website
                  </a>
                  <button type="button" role="menuitem" className="ctf-account-link ctf-account-signout" onClick={() => void handleLogout()}>
                    Sign out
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
    </div>
  );
}
