import { useEffect, useState, type ReactNode } from "react";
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
    return [{ to: "/events", label: "Events" }];
  }
  const links: Array<{ to: string; label: string; end?: boolean }> = [
    { to: "/", label: "Dashboard", end: true },
    { to: "/events", label: "Events" },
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
        <Link to="/" className="brand-link" aria-label="KIUT Cyber CTF home">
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
      <div className="dc-footer-lines" aria-hidden="true">
        <svg viewBox="0 0 1440 120" preserveAspectRatio="none" fill="none">
          <path d="M0 84C180 48 342 114 560 110C780 106 900 44 1120 54C1250 60 1360 80 1440 100" stroke="rgb(var(--brand-green))" strokeOpacity="0.45" strokeWidth="1.25" />
          <path d="M0 84C180 48 342 114 560 110C780 106 900 44 1120 54C1250 60 1360 80 1440 100" stroke="rgb(var(--brand-blue))" strokeOpacity="0.5" strokeWidth="1.25" />
        </svg>
      </div>
      <div className="dc-footer-inner">
        <div className="dc-footer-top">
          <div className="dc-footer-brand">
            <Link to="/" aria-label="KIUT Cyber CTF home">
              <img
                src="/brand/kiut-digital-club-logo.png"
                alt="KIUT Digital Club"
                width={960}
                height={633}
                className="dc-footer-logo"
              />
            </Link>
            <p>
              KIUT Cyber Competition is the cybersecurity competition platform of KIUT Digital Club.
              It brings students from participating institutions together to practise, compete and learn.
            </p>
          </div>
          <div className="dc-footer-callout">
            <p className="dc-footer-label">KIUT Cyber Competition 2027</p>
            <h2>Ready to test your skills?</h2>
            <p>Registration is open to students from the six participating institutions. Reserve your place early.</p>
            <div className="dc-footer-actions">
              <Link className="button" to="/register">Register for the competition</Link>
              <Link className="dc-footer-arrow-link" to="/events">Explore the event <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </div>

        <div className="dc-footer-columns">
          <nav aria-label="Competition">
            <p className="dc-footer-col-title">Competition</p>
            <Link to="/events">Events</Link>
            <Link to="/events/kiut-cyber-competition">Event details</Link>
            <Link to="/register">Register</Link>
            <Link to="/login">Sign in</Link>
          </nav>
          <nav aria-label="Participants">
            <p className="dc-footer-col-title">Participants</p>
            <Link to="/">Dashboard</Link>
            <Link to="/applications">My applications</Link>
            <Link to="/notifications">Notifications</Link>
            <Link to="/ticket">My ticket</Link>
          </nav>
          <nav aria-label="Organisers">
            <p className="dc-footer-col-title">Organisers</p>
            <Link to="/admin">Admin area</Link>
            <Link to="/checkin">Check-in desk</Link>
            <Link to="/denied">Access help</Link>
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

        <div className="dc-footer-base">
          <p>© 2026 KIUT Digital Club — Cyber CTF. All rights reserved.</p>
          <p>Student technology community · Kampala International University in Tanzania</p>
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
  aside,
  wide = false,
}: {
  title: string;
  intro: string;
  children: ReactNode;
  aside?: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="dc-auth-shell">
      <header className="dc-auth-topbar">
        <Link to="/" className="dc-auth-back">← Back to website</Link>
        <div className="dc-auth-top-right">
          <span className="dc-auth-club">KIUT Digital Club</span>
          <ThemeToggle />
        </div>
      </header>
      <main className="dc-auth-main">
        <div className={`dc-auth-card${wide ? " dc-auth-card-wide" : ""}`}>
          <div className="dc-auth-brand-row">
            <Link to="/" aria-label="KIUT Cyber CTF home" className="dc-auth-logo">
              <img
                src="/brand/kiut-digital-club-logo.png"
                alt="KIUT Digital Club"
                width={960}
                height={633}
              />
            </Link>
            <span>KIUT Digital Club</span>
          </div>
          <div className="dc-auth-heading">
            <h1>{title}</h1>
            <p>{intro}</p>
          </div>
          {aside && <div className="dc-auth-aside">{aside}</div>}
          <div className="dc-auth-content">{children}</div>
        </div>
      </main>
      <footer className="dc-auth-footer">
        <p>KIUT Digital Club · Student technology community</p>
      </footer>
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
