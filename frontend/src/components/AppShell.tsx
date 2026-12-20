import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import ThemeToggle from "./ThemeToggle";

const DIGITAL_CLUB_URL =
  (import.meta.env.VITE_DIGITAL_CLUB_URL as string | undefined) ?? "https://digitalclubwebmcp.vercel.app/";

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

function FileIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.5 3.5h7l4 4v13h-11z" />
      <path d="M13.5 3.5v4h4M9 12h6M9 15.5h6" />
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

function TicketIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.5 7.5h17v3a2 2 0 0 0 0 3v3h-17v-3a2 2 0 0 0 0-3z" />
      <path d="M14.5 7.5v9" strokeDasharray="2 2" />
    </svg>
  );
}

function ShieldIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3.5 19 6v6c0 4.2-2.8 7-7 8.5-4.2-1.5-7-4.3-7-8.5V6z" />
      <path d="m9 12 2 2 4-4.5" />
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

function navItems(isAdmin: boolean): NavItem[] {
  const items: NavItem[] = [
    { to: "/", label: "Home", icon: HomeIcon, end: true, match: ["/"] },
    { to: "/competition", label: "Challenges", icon: FlagIcon, match: ["/competition", "/events"] },
    { to: "/applications", label: "Applications", icon: FileIcon, match: ["/applications"] },
    { to: "/notifications", label: "Notifications", icon: BellIcon, match: ["/notifications"] },
    { to: "/ticket", label: "Ticket", icon: TicketIcon, match: ["/ticket"] },
  ];
  if (isAdmin) {
    items.push({ to: "/admin", label: "Admin", icon: ShieldIcon, match: ["/admin", "/checkin"] });
  }
  return items;
}

function itemActive(item: NavItem, pathname: string) {
  if (item.end) return pathname === item.to;
  return (item.match ?? [item.to]).some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

function pageTitle(pathname: string) {
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/competition")) return "Challenges";
  if (pathname.startsWith("/events/")) return "Workspace";
  if (pathname.startsWith("/applications")) return "Applications";
  if (pathname.startsWith("/notifications")) return "Notifications";
  if (pathname.startsWith("/ticket")) return "Ticket";
  if (pathname.startsWith("/admin")) return "Admin";
  if (pathname.startsWith("/checkin")) return "Check-in";
  return "Cyber CTF";
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { session, logout } = useAuth();
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement | null>(null);

  const items = navItems(Boolean(session?.is_administrator));
  const title = pageTitle(pathname);
  const fullName = session?.user.full_name || session?.user.display_name || session?.user.username || "Account";
  const email = session?.user.email ?? "";
  const roleLabel = session?.user.account_category === "ADMINISTRATOR" ? "Administrator" : session?.user.account_category === "GUEST" ? "Attendee" : "Competitor";

  useEffect(() => {
    setMobileOpen(false);
    setAccountOpen(false);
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

  useEffect(() => {
    if (hash !== "#account") return undefined;
    const timer = window.setTimeout(() => {
      document.getElementById("account")?.scrollIntoView({ block: "start" });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [hash, pathname]);

  async function handleLogout() {
    await logout();
    setAccountOpen(false);
    setMobileOpen(false);
    navigate("/login", { replace: true });
  }

  const navLinks = (onNavigate?: () => void) =>
    items.map((item) => {
      const Icon = item.icon;
      return (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={`ctf-nav-item${itemActive(item, pathname) ? " active" : ""}`}
        >
          <Icon className="ctf-nav-icon" />
          <span>{item.label}</span>
        </NavLink>
      );
    });

  return (
    <div className="ctf-app">
      <aside className="ctf-app-rail" aria-label="Cyber CTF navigation">
        <div className="ctf-rail-block ctf-rail-brand">
          <Link to="/" className="ctf-rail-brand-link" aria-label="Cyber CTF dashboard">
            <img src="/brand/kiut-digital-club-logo.png" alt="" width={960} height={633} />
            <span>
              <strong>KIUT Digital Club</strong>
              <small>Cyber CTF</small>
            </span>
          </Link>
        </div>

        <div className="ctf-rail-center">
          <nav className="ctf-rail-block ctf-rail-nav" aria-label="Dashboard navigation">
            {navLinks()}
          </nav>
        </div>

        <div className="ctf-rail-block ctf-rail-bottom">
          <Link to="/#account" className="ctf-nav-item">
            <SettingsIcon className="ctf-nav-icon" />
            <span>Account</span>
          </Link>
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
                {navLinks(() => setMobileOpen(false))}
              </nav>
            </div>
            <div className="ctf-rail-block ctf-rail-bottom">
              <Link to="/#account" className="ctf-nav-item" onClick={() => setMobileOpen(false)}>
                <SettingsIcon className="ctf-nav-icon" />
                <span>Account</span>
              </Link>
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
              <p>{title}</p>
            </div>

            <div className="ctf-rail-block ctf-topbar-theme">
              <ThemeToggle />
            </div>

            <Link to="/notifications" className="ctf-rail-block ctf-topbar-round" aria-label="Notifications">
              <BellIcon />
            </Link>

            <div className="ctf-account-wrap" ref={accountRef}>
              <button
                type="button"
                className="ctf-rail-block ctf-topbar-round ctf-account-trigger"
                aria-label="Account menu"
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                onClick={() => setAccountOpen((open) => !open)}
              >
                <span className="ctf-avatar">{initials(fullName)}</span>
              </button>
              {accountOpen && (
                <div className="ctf-account-menu" role="menu">
                  <div className="ctf-account-meta">
                    <strong>{fullName}</strong>
                    {email && <span>{email}</span>}
                    <small>{roleLabel}</small>
                  </div>
                  <Link to="/#account" role="menuitem" className="ctf-account-link" onClick={() => setAccountOpen(false)}>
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
    </div>
  );
}
