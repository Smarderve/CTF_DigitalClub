import { createPortal } from "react-dom";
import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import LogoReveal from "./LogoReveal";
import { logoutExitDelay, markLogoutReturn } from "./transitionTiming";
import { api } from "../api/client";
import { DIGITAL_CLUB_GIRAFFE_HEIGHT, DIGITAL_CLUB_GIRAFFE_MARK, DIGITAL_CLUB_GIRAFFE_WIDTH, DIGITAL_CLUB_LOGO_HEIGHT, DIGITAL_CLUB_LOGO_TRANSPARENT, DIGITAL_CLUB_LOGO_WIDTH } from "../brand";

export const DIGITAL_CLUB_URL =
  (import.meta.env.VITE_DIGITAL_CLUB_URL as string | undefined) ?? "https://digitalclubwebmcp.vercel.app/";

export function BrandMark() {
  return (
    <span className="brand">
      <img
        src={DIGITAL_CLUB_LOGO_TRANSPARENT}
        alt="KIUT Digital Club"
        width={DIGITAL_CLUB_LOGO_WIDTH}
        height={DIGITAL_CLUB_LOGO_HEIGHT}
        className="brand-logo"
      />
      <span className="brand-divider" aria-hidden="true" />
      <span className="brand-product">Cyber Competition</span>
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
    { to: "/challenges", label: "Challenges" },
    { to: "/tickets", label: "Tickets" },
    { to: "/certificates", label: "Certificates" },
    { to: "/applications", label: "Applications" },
    { to: "/notifications", label: "Notifications" },
  ];
  if (session.is_administrator) links.push({ to: "/admin", label: "Admin" });
  return links;
}

export function TopBar() {
  const [open, setOpen] = useState(false);
  const [logoutPhase, setLogoutPhase] = useState<"idle" | "exiting" | "revealing">("idle");
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const links = primaryLinks(session);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  function handleLogout() {
    if (logoutPhase !== "idle") return;
    setOpen(false);
    setLogoutPhase("exiting");
    document.documentElement.classList.add("is-logging-out");
    window.setTimeout(() => {
      setLogoutPhase("revealing");
      void api.logout().catch(() => undefined);
    }, logoutExitDelay());
  }

  function finishLogout() {
    document.documentElement.classList.remove("is-logging-out");
    markLogoutReturn();
    void logout().finally(() => {
      setLogoutPhase("idle");
      navigate("/login", { replace: true });
    });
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
          Log out
        </button>
      ) : (
        <>
          <Link to="/login" className="mobile-signin">Login</Link>
          <Link to="/register" className="button button-full">Register for the competition</Link>
        </>
      )}
    </>
  );

  if (logoutPhase === "revealing") {
    return createPortal(<LogoReveal variant="logout" onDone={finishLogout} />, document.body);
  }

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
              Login
            </Link>
          )}
          {session && (
            <button type="button" className="nav-logout" onClick={() => void handleLogout()}>
              Log out
            </button>
          )}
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
                src={DIGITAL_CLUB_LOGO_TRANSPARENT}
                alt="KIUT Digital Club"
                width={DIGITAL_CLUB_LOGO_WIDTH}
                height={DIGITAL_CLUB_LOGO_HEIGHT}
                className="dc-footer-logo"
              />
            </Link>
            <p>Cybersecurity competition platform of KIUT Digital Club.</p>
          </div>
          <div className="dc-footer-columns">
            <nav aria-label="Competition">
              <p className="dc-footer-col-title">Competition</p>
              <Link to="/register">Register</Link>
              <Link to="/login">Login</Link>
            </nav>
            <nav aria-label="Participants">
              <p className="dc-footer-col-title">Participants</p>
              <Link to="/">Dashboard</Link>
              <Link to="/applications">Applications</Link>
              <Link to="/notifications">Notifications</Link>
              <Link to="/tickets">Tickets</Link>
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

export function AuthBrand() {
  return (
    <aside className="ctf-auth-brand" aria-label="KIUT Cyber Competition">
      <img
        className="ctf-auth-giraffe"
        src={DIGITAL_CLUB_GIRAFFE_MARK}
        alt=""
        aria-hidden="true"
        width={DIGITAL_CLUB_GIRAFFE_WIDTH}
        height={DIGITAL_CLUB_GIRAFFE_HEIGHT}
      />
      <svg
        className="ctf-auth-network"
        viewBox="0 0 720 900"
        preserveAspectRatio="xMidYMin slice"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <pattern id="ctfAuthGrid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M48 0H0V48" fill="none" stroke="#13A9E3" strokeOpacity="0.09" strokeWidth="1" />
          </pattern>
          <radialGradient id="ctfAuthGridFade" cx="0.72" cy="0.3" r="0.78">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="0.55" stopColor="#ffffff" stopOpacity="0.42" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <mask id="ctfAuthGridMask">
            <rect width="720" height="900" fill="url(#ctfAuthGridFade)" />
          </mask>
        </defs>
        <rect width="720" height="900" fill="url(#ctfAuthGrid)" mask="url(#ctfAuthGridMask)" />

        {/* Quiet connected-node traces kept in the upper corner, away from the logo, title and giraffe. */}
        <g fill="none" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M720 58H676L646 28H572" stroke="#06AC6A" strokeOpacity="0.44" />
          <path d="M720 126H694L668 100V74" stroke="#13A9E3" strokeOpacity="0.38" />
        </g>
        <g>
          <circle cx="572" cy="28" r="3.2" fill="#041c22" stroke="#06AC6A" strokeOpacity="0.72" strokeWidth="1.2" />
          <circle cx="572" cy="28" r="1.1" fill="#eafff7" fillOpacity="0.85" />
          <circle cx="668" cy="74" r="3.2" fill="#041c22" stroke="#13A9E3" strokeOpacity="0.72" strokeWidth="1.2" />
          <circle cx="668" cy="74" r="1.1" fill="#eafff7" fillOpacity="0.85" />
        </g>
      </svg>

      <div className="ctf-auth-brand-inner">
        <a href={DIGITAL_CLUB_URL} className="ctf-auth-logo" aria-label="KIUT Digital Club website">
          <img
            src={DIGITAL_CLUB_LOGO_TRANSPARENT}
            alt="KIUT Digital Club"
            width={DIGITAL_CLUB_LOGO_WIDTH}
            height={DIGITAL_CLUB_LOGO_HEIGHT}
          />
        </a>

        <div className="ctf-auth-brand-copy">
          <p className="ctf-auth-display">
            <span>
              <span className="ctf-auth-display-kiut">KIUT</span>{" "}
              <span className="ctf-auth-display-cyber">Cyber</span>
            </span>
            <span className="ctf-auth-display-cyber">Competition</span>
          </p>
        </div>
      </div>
    </aside>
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
      <AuthBrand />

      <main className="ctf-auth-panel">
        <div className={`ctf-auth-panel-inner${wide ? " wide" : ""}`}>
          <div className="ctf-auth-utility">
            <a href={DIGITAL_CLUB_URL} className="ctf-auth-back">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 3.5 5 8l4.5 4.5" />
              </svg>
              Digital Club website
            </a>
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
  const { status, session } = useAuth();
  const location = useLocation();
  if (status === "anonymous") {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  if (session?.must_change_password && location.pathname !== "/change-password") {
    return <Navigate to="/change-password" replace />;
  }
  return <>{children}</>;
}

export { default as LoadingScreen } from "./LoadingScreen";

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
          Login with another account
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
