import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Icon } from "@iconify/react";
import houseIcon from "@iconify-icons/lucide/house";
import usersIcon from "@iconify-icons/lucide/users";
import clipboardIcon from "@iconify-icons/lucide/clipboard-check";
import flagIcon from "@iconify-icons/lucide/flag";
import trophyIcon from "@iconify-icons/lucide/trophy";
import ticketIcon from "@iconify-icons/lucide/ticket";
import awardIcon from "@iconify-icons/lucide/award";
import megaphoneIcon from "@iconify-icons/lucide/megaphone";
import buildingIcon from "@iconify-icons/lucide/building-2";
import cogIcon from "@iconify-icons/lucide/cog";
import shieldIcon from "@iconify-icons/lucide/shield";
import scrollTextIcon from "@iconify-icons/lucide/scroll-text";
import barChartIcon from "@iconify-icons/lucide/bar-chart-3";
import userCircleIcon from "@iconify-icons/lucide/user-circle";
import logOutIcon from "@iconify-icons/lucide/log-out";
import menuIcon from "@iconify-icons/lucide/menu";
import xIcon from "@iconify-icons/lucide/x";
import chevronLeftIcon from "@iconify-icons/lucide/chevron-left";
import chevronRightIcon from "@iconify-icons/lucide/chevron-right";
import searchIcon from "@iconify-icons/lucide/search";
import bellIcon from "@iconify-icons/lucide/bell";
import { DIGITAL_CLUB_LOGO_TRANSPARENT } from "../brand";
import LogoReveal from "./LogoReveal";
import { logoutExitDelay, markLogoutReturn } from "./transitionTiming";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { useOptionalNotifications } from "../notifications/NotificationContext";
import { formatDateTime } from "../format";

const STORAGE_KEY = "kiut-admin-sidebar-collapsed";

type NavItem = { to: string; label: string; icon: any; exact?: boolean };

const overview: NavItem[] = [{ to: "/admin", label: "Dashboard", icon: houseIcon, exact: true }];

const competition: NavItem[] = [
  { to: "/admin/users", label: "Users", icon: usersIcon },
  { to: "/admin/registrations", label: "Applications & Registrations", icon: clipboardIcon },
  { to: "/admin/challenges", label: "Challenges", icon: flagIcon },
  { to: "/admin/scoring", label: "Leaderboard & Scoring", icon: trophyIcon },
  { to: "/admin/tickets", label: "Ticket Management", icon: ticketIcon },
  { to: "/admin/certificates", label: "Certificates", icon: awardIcon },
  { to: "/admin/announcements", label: "Announcements & Notifications", icon: megaphoneIcon },
];

const platform: NavItem[] = [
  { to: "/admin/universities", label: "Universities", icon: buildingIcon },
  { to: "/admin/settings", label: "Competition Settings", icon: cogIcon },
  { to: "/admin/accounts", label: "Admin Accounts & Permissions", icon: shieldIcon },
  { to: "/admin/audit", label: "Audit Logs", icon: scrollTextIcon },
  { to: "/admin/reports", label: "Reports & Exports", icon: barChartIcon },
];

function Section({ title, collapsed, items }: { title: string; collapsed: boolean; items: NavItem[] }) {
  return (
    <div className="admin-nav-section">
      {!collapsed && <div className="admin-nav-section-title">{title}</div>}
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.exact}
          className={({ isActive }) => `admin-nav-item${isActive ? " is-active" : ""}`}
          title={collapsed ? item.label : undefined}
        >
          <Icon icon={item.icon} width={18} height={18} />
          {!collapsed && <span>{item.label}</span>}
        </NavLink>
      ))}
    </div>
  );
}

export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [logoutPhase, setLogoutPhase] = useState<"idle" | "exiting" | "revealing">("idle");
  const location = useLocation();
  const navigate = useNavigate();
  const { session, logout } = useAuth();
  const notifications = useOptionalNotifications();

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, collapsed ? "1" : "0");
    } catch {
      // Ignore storage failures.
    }
  }, [collapsed]);

  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const title = useMemo(() => {
    const map: Record<string, string> = {
      "/admin": "Dashboard",
      "/admin/users": "Users",
      "/admin/registrations": "Applications & Registrations",
      "/admin/challenges": "Challenges",
      "/admin/scoring": "Leaderboard & Scoring",
      "/admin/tickets": "Ticket Management",
      "/admin/certificates": "Certificates",
      "/admin/announcements": "Announcements & Notifications",
      "/admin/universities": "Universities",
      "/admin/settings": "Competition Settings",
      "/admin/accounts": "Admin Accounts & Permissions",
      "/admin/audit": "Audit Logs",
      "/admin/reports": "Reports & Exports",
      "/admin/search": "Global Search",
      "/admin/account": "Settings",
    };
    if (location.pathname.startsWith("/admin/users/")) return "User Detail";
    if (location.pathname.startsWith("/admin/registrations/")) return "Application Detail";
    if (location.pathname.startsWith("/admin/challenges/")) return "Challenge Detail";
    return map[location.pathname] ?? "Administration";
  }, [location.pathname]);

  const submitSearch = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      const value = query.trim();
      if (!value) return;
      navigate(`/admin/search?q=${encodeURIComponent(value)}`);
    },
    [navigate, query],
  );

  function handleLogout() {
    if (logoutPhase !== "idle") return;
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

  return (
    <div className={`admin-shell${collapsed ? " is-collapsed" : ""}${mobileOpen ? " is-mobile-open" : ""}${logoutPhase !== "idle" ? " is-logging-out" : ""}`}>
      {mobileOpen && <button className="admin-mobile-backdrop" type="button" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <aside className="admin-sidebar" aria-label="Administration navigation">
        <div className="admin-sidebar-brand">
          <img src={DIGITAL_CLUB_LOGO_TRANSPARENT} alt="KIUT Digital Club" className="admin-sidebar-logo" />
          {!collapsed && (
            <div className="admin-sidebar-brand-text">
              <strong>KIUT Digital Club</strong>
              <span>Administration</span>
            </div>
          )}
          <button
            type="button"
            className="admin-sidebar-collapse"
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
          >
            <Icon icon={collapsed ? chevronRightIcon : chevronLeftIcon} width={16} height={16} />
          </button>
        </div>
        <nav className="admin-sidebar-nav">
          <Section title="OVERVIEW" collapsed={collapsed} items={overview} />
          <Section title="COMPETITION MANAGEMENT" collapsed={collapsed} items={competition} />
          <Section title="PLATFORM MANAGEMENT" collapsed={collapsed} items={platform} />
        </nav>
        <div className="admin-sidebar-footer">
          <NavLink to="/admin/account" className={({ isActive }) => `admin-nav-item${isActive ? " is-active" : ""}`} title={collapsed ? "Settings" : undefined}>
            <Icon icon={userCircleIcon} width={18} height={18} />
            {!collapsed && <span>Settings</span>}
          </NavLink>
          <button type="button" className="admin-nav-item admin-nav-logout" onClick={handleLogout} title={collapsed ? "Log out" : undefined}>
            <Icon icon={logOutIcon} width={18} height={18} />
            {!collapsed && <span>Log out</span>}
          </button>
        </div>
      </aside>

      <div className="admin-main">
        <header className="admin-header">
          <button type="button" className="admin-mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Icon icon={menuIcon} width={18} height={18} />
          </button>
          <div className="admin-header-title">
            <h1>{title}</h1>
            <div className="admin-header-subtitle">
              {session ? `${session.user.full_name || session.user.username} · ${session.roles?.[0] ?? "Administrator"}` : "Administrator"}
              {session?.mfa_verified ? " · MFA verified" : ""}
            </div>
          </div>
          <form className="admin-header-search" onSubmit={submitSearch}>
            <Icon icon={searchIcon} width={16} height={16} />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search users, tickets, challenges…" aria-label="Global search" />
          </form>
          <div className="admin-header-actions">
            <button type="button" className="admin-icon-button" onClick={() => navigate("/admin/announcements")} title="Notifications">
              <Icon icon={bellIcon} width={18} height={18} />
              {notifications && notifications.unreadCount > 0 && <span className="admin-badge">{notifications.unreadCount}</span>}
            </button>
            <div className="admin-profile-chip">
              <strong>{session?.user.full_name || session?.user.username}</strong>
              <span>{session?.roles?.join(", ") || "Administrator"}</span>
            </div>
          </div>
        </header>
        <main className="admin-content">
          <div className="admin-content-transition" key={location.pathname}>
            <Outlet />
        {logoutPhase === "revealing" && createPortal(<LogoReveal variant="logout" onDone={finishLogout} />, document.body)}
          </div>
        </main>
      </div>
    </div>
  );
}

export function AdminPageFrame({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

