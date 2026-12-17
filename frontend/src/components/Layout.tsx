import { useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import ThemeToggle from "./ThemeToggle";

export function BrandMark() {
  return (
    <span className="brand">
      <img
        src="/brand/kiut-digital-club-logo.png"
        alt="KIUT Digital Club"
        width={960}
        height={633}
        className="brand-logo"
      />
      <span className="brand-product">Cyber CTF</span>
    </span>
  );
}

function MenuIcon({ open }: { open: boolean }) {
  return open ? (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

function primaryLinks(session: ReturnType<typeof useAuth>["session"]) {
  if (!session) {
    return [
      { to: "/events", label: "Events" },
      { to: "/login", label: "Sign in" },
      { to: "/register", label: "Register" },
    ];
  }
  const links = [
    { to: "/", label: "Dashboard", end: true },
    { to: "/events", label: "Events" },
    { to: "/competition", label: "Challenges" },
    { to: "/ticket", label: "Ticket" },
    { to: "/applications", label: "Applications" },
    { to: "/notifications", label: "Notifications" },
  ];
  if (session.is_administrator) links.push({ to: "/admin", label: "Admin", end: false });
  return links;
}

export function TopBar() {
  const [open, setOpen] = useState(false);
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const links = primaryLinks(session);

  async function handleLogout() {
    await logout();
    setOpen(false);
    navigate("/login", { replace: true });
  }

  const nav = (
    <>
      {links.map((link) => (
        <NavLink key={link.to} to={link.to} end={"end" in link ? Boolean(link.end) : false}>
          {link.label}
        </NavLink>
      ))}
      {session && (
        <button type="button" className="button button-small button-quiet" onClick={() => void handleLogout()}>
          Sign out
        </button>
      )}
    </>
  );

  return (
    <header className="topbar-shell">
      <div className="topbar">
        <Link to="/" className="brand-link" aria-label="KIUT Cyber CTF home">
          <BrandMark />
        </Link>
        <nav className="topnav" aria-label="Primary">
          {nav}
        </nav>
        <div className="topbar-actions">
          <ThemeToggle />
          <button
            type="button"
            className="nav-toggle"
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label={open ? "Close navigation menu" : "Open navigation menu"}
            onClick={() => setOpen((value) => !value)}
          >
            <MenuIcon open={open} />
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-navigation" className="mobile-nav" aria-label="Mobile primary" onClick={() => setOpen(false)}>
          <div className="mobile-nav-inner">{nav}</div>
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <img
            src="/brand/kiut-digital-club-logo.png"
            alt="KIUT Digital Club"
            width={960}
            height={633}
            className="footer-logo"
          />
          <p>KIUT Cyber CTF is the competition platform of KIUT Digital Club for events, registration and live competition.</p>
        </div>
        <div className="footer-columns">
          <nav aria-label="Platform">
            <p className="footer-title">Platform</p>
            <Link to="/events">Events</Link>
            <Link to="/competition">Competition</Link>
            <Link to="/login">Sign in</Link>
            <Link to="/register">Create an account</Link>
          </nav>
          <nav aria-label="Account">
            <p className="footer-title">Account</p>
            <Link to="/">Dashboard</Link>
            <Link to="/applications">My applications</Link>
            <Link to="/notifications">Notifications</Link>
          </nav>
        </div>
      </div>
      <div className="footer-base">
        <p>© 2026 KIUT Digital Club · Cyber CTF</p>
        <p>Individual competition · KIUT Digital Club</p>
      </div>
    </footer>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const { pathname } = useLocation();
  const isAdminArea = Boolean(session?.is_administrator) && (pathname.startsWith("/admin") || pathname.startsWith("/checkin"));

  return (
    <div className="site-shell">
      <main className="page" id="main">
        <div className="page-inner">
          {isAdminArea ? (
            <div className="admin-layout">
              <aside className="admin-sidebar">
              </aside>
              <div className="admin-main">{children}</div>
            </div>
          ) : (
            children
          )}
        </div>
      </main>
      {!session && <SiteFooter />}
    </div>
  );
}

export function AuthLayout({
  title,
  intro,
  children,
  aside,
}: {
  title: string;
  intro: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <div className="auth-shell">
      <aside className="auth-aside">
        <Link to="/" className="brand-link auth-brand" aria-label="KIUT Cyber CTF home">
          <BrandMark />
        </Link>
        <div className="auth-aside-copy">
          <p className="eyebrow">Competition platform</p>
          <h1>{title}</h1>
          <p className="aside-copy">{intro}</p>
          {aside}
        </div>
        <p className="aside-foot">KIUT Digital Club · Individual competition</p>
      </aside>
      <main className="auth-main">
        <div className="auth-top">
          <ThemeToggle />
        </div>
        <div className="auth-content">{children}</div>
      </main>
    </div>
  );
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const location = useLocation();
  if (status === "anonymous") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}

export function LoadingScreen({ label = "Checking your session" }: { label?: string }) {
  return (
    <div className="center-state" role="status" aria-live="polite">
      <BrandMark />
      <div className="spinner" aria-hidden="true" />
      <p>{label}…</p>
    </div>
  );
}

export function AuthErrorScreen({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="center-state" role="alert">
      <BrandMark />
      <p className="eyebrow error-text">Authentication service unavailable</p>
      <h1 className="state-title">We could not check your session</h1>
      <p>{message}</p>
      <button type="button" className="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

export function AccessDenied({ message }: { message?: string }) {
  return (
    <section className="state-panel" role="alert">
      <p className="eyebrow error-text">403 · Access denied</p>
      <h1>You do not have access to this area</h1>
      <p>
        {message ??
          "This page needs a permission that your account does not hold. If you think this is a mistake, contact the competition organisers."}
      </p>
      <div className="actions">
        <Link className="button button-secondary" to="/">
          Back to your account
        </Link>
        <Link className="button button-quiet" to="/login">
          Sign in with another account
        </Link>
      </div>
    </section>
  );
}

export function FieldError({ messages }: { messages?: string[] }) {
  if (!messages || messages.length === 0) return null;
  return (
    <p className="field-error" role="alert">
      {messages.join(" ")}
    </p>
  );
}
