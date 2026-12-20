import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import ThemeToggle from "./ThemeToggle";

const DIGITAL_CLUB_URL =
  (import.meta.env.VITE_DIGITAL_CLUB_URL as string | undefined) ?? "https://digitalclubwebmcp.vercel.app/";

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
      <span className="brand-divider" aria-hidden="true" />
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
    return [];
  }
  const links: Array<{ to: string; label: string; end?: boolean }> = [
    { to: "/", label: "Dashboard", end: true },
    { to: "/competition", label: "Challenges" },
    { to: "/ticket", label: "Ticket" },
    { to: "/applications", label: "Applications" },
    { to: "/notifications", label: "Notifications" },
  ];
  if (session.is_administrator) links.push({ to: "/admin", label: "Admin" });
  return links;
}

export function TopBar() {
  const [open, setOpen] = useState(false);
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const links = primaryLinks(session);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  async function handleLogout() {
    await logout();
    setOpen(false);
    navigate("/login", { replace: true });
  }

  const navLinks = links.map((link) => (
    <NavLink key={link.to} to={link.to} end={Boolean(link.end)}>
      {link.label}
    </NavLink>
  ));

  const mobileContent = (
    <>
      {navLinks}
      {session ? (
        <button type="button" className="button button-secondary mobile-signout" onClick={() => void handleLogout()}>
          Sign out
        </button>
      ) : (
        <>
          <Link to="/login" className="mobile-signin">Sign in</Link>
          <Link to="/register" className="button button-full">Register for the competition</Link>
        </>
      )}
    </>
  );

  return (
    <header className="site-header">
      <div className="site-header-inner glass-nav">
        <Link to="/" className="brand-link" aria-label="KIUT Cyber Competition">
          <BrandMark />
        </Link>

        <nav className="topnav" aria-label="Primary">
          {navLinks}
        </nav>

        <div className="topbar-actions">
          {!session && (
            <Link to="/login" className="nav-login">
              Sign in
            </Link>
          )}
          {session && (
            <button type="button" className="nav-logout" onClick={() => void handleLogout()}>
              Sign out
            </button>
          )}
          <ThemeToggle />
          {!session && (
            <Link to="/register" className="button button-nav">
              Register
            </Link>
          )}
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
        <nav id="mobile-navigation" className="dc-mobile-nav" aria-label="Mobile primary">
          <div className="dc-mobile-nav-inner">{mobileContent}</div>
        </nav>
      )}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="dc-footer">
      <div className="dc-footer-inner">
        <div className="dc-footer-top">
          <div className="dc-footer-brand">
            <Link to="/" aria-label="KIUT Cyber Competition">
              <img
                src="/brand/kiut-digital-club-logo.png"
                alt="KIUT Digital Club"
                width={960}
                height={633}
                className="dc-footer-logo"
              />
            </Link>
            <p>Cybersecurity competition platform of KIUT Digital Club.</p>
          </div>
          <div className="dc-footer-columns">
            <nav aria-label="Competition">
              <p className="dc-footer-col-title">Competition</p>
              <Link to="/register">Register</Link>
              <Link to="/login">Sign in</Link>
            </nav>
            <nav aria-label="Participants">
              <p className="dc-footer-col-title">Participants</p>
              <Link to="/">Dashboard</Link>
              <Link to="/applications">Applications</Link>
              <Link to="/notifications">Notifications</Link>
              <Link to="/ticket">Ticket</Link>
            </nav>
            <nav aria-label="Organisers">
              <p className="dc-footer-col-title">Organisers</p>
              <Link to="/admin">Admin</Link>
              <Link to="/checkin">Check-in</Link>
            </nav>
            <div className="dc-footer-contact">
              <p className="dc-footer-col-title">Contact</p>
              <ul>
                <li><a href="mailto:digitalclub@kiut.ac.tz">digitalclub@kiut.ac.tz</a></li>
                <li><a href="tel:+255716153399">+255 716 153 399</a></li>
                <li>KIUT Campus, Gongo la Mboto</li>
                <li>Dar es Salaam, Tanzania</li>
              </ul>
            </div>
          </div>
        </div>

        <div className="dc-footer-base">
          <p>© 2026 KIUT Digital Club</p>
          <p>Kampala International University in Tanzania</p>
        </div>
      </div>
    </footer>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const isAdminArea = pathname.startsWith("/admin") || pathname.startsWith("/checkin");

  return (
    <div className="site-shell">
      <main className="page" id="main">
        <div className="page-inner">{children}</div>
      </main>
      {!isAdminArea && <SiteFooter />}
    </div>
  );
}

export function AuthLayout({
  title,
  intro,
  children,
  wide = false,
}: {
  title: string;
  intro?: string;
  children: ReactNode;
  aside?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ctf-auth">
      <aside className="ctf-auth-brand" aria-label="KIUT Digital Club Cyber Competition">
        <svg className="ctf-auth-art" viewBox="0 0 760 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
          <circle cx="642" cy="278" r="196" fill="#13A9E3" />
          <g fill="none" stroke="#fff" strokeWidth="1.2">
            <circle cx="642" cy="278" r="266" opacity="0.46" />
            <circle cx="642" cy="278" r="358" opacity="0.28" />
            <circle cx="642" cy="278" r="468" opacity="0.16" />
          </g>
          <path d="M-130 842A430 430 0 0 1 300 412" fill="none" stroke="#fff" strokeWidth="1.2" opacity="0.34" />
          <path d="M-130 940A552 552 0 0 1 422 388" fill="none" stroke="#fff" strokeWidth="1.2" opacity="0.2" />
          <circle cx="642" cy="278" r="6" fill="#fff" />
          <circle cx="118" cy="170" r="5" fill="#fff" opacity="0.8" />
          <circle cx="362" cy="754" r="4" fill="#13A9E3" />
        </svg>

        <a href={DIGITAL_CLUB_URL} className="ctf-auth-logo" aria-label="KIUT Digital Club website">
          <span className="ctf-auth-logo-chip">
            <img
              src="/brand/kiut-digital-club-logo.png"
              alt="KIUT Digital Club"
              width={960}
              height={633}
            />
          </span>
          <span className="ctf-auth-logo-name">KIUT Digital Club</span>
        </a>

        <div className="ctf-auth-brand-copy">
          <p className="ctf-auth-display">
            Cyber
            <br />
            Competition
          </p>
        </div>
      </aside>

      <main className="ctf-auth-panel">
        <div className={`ctf-auth-panel-inner${wide ? " wide" : ""}`}>
          <div className="ctf-auth-utility">
            <a href={DIGITAL_CLUB_URL} className="ctf-auth-back">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 3.5 5 8l4.5 4.5" />
              </svg>
              Digital Club website
            </a>
            <ThemeToggle />
          </div>

          <div className={`ctf-auth-form-wrap${wide ? " wide" : ""}`}>
            <header className="ctf-auth-head">
              <h1>{title}</h1>
              {intro ? <p>{intro}</p> : null}
            </header>
            <div className="ctf-auth-body">{children}</div>
          </div>
        </div>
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
      <h1>Access denied</h1>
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
