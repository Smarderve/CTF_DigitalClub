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
        className="ctf-auth-circuit"
        viewBox="0 0 720 980"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <pattern id="ctfAuthGrid" width="40" height="40" patternUnits="userSpaceOnUse">
            <path d="M40 0H0V40" fill="none" stroke="#13A9E3" strokeOpacity="0.11" strokeWidth="1" />
          </pattern>
          <radialGradient id="ctfAuthGridFade" cx="0.7" cy="0.4" r="0.75">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.9" />
            <stop offset="0.55" stopColor="#ffffff" stopOpacity="0.5" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
          <mask id="ctfAuthGridMask">
            <rect width="720" height="980" fill="url(#ctfAuthGridFade)" />
          </mask>
        </defs>
        <rect width="720" height="980" fill="url(#ctfAuthGrid)" mask="url(#ctfAuthGridMask)" />

        {/* Structured circuit module and its five trace branches. */}
        <g fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M388 220H476L520 264V320" stroke="#06AC6A" strokeOpacity="0.82" />
          <path d="M580 320V264L612 232H648" stroke="#13A9E3" strokeOpacity="0.78" />
          <path d="M500 356H452L420 388V444H356" stroke="#13A9E3" strokeOpacity="0.58" />
          <path d="M604 388H628V650L596 682H512" stroke="#06AC6A" strokeOpacity="0.84" />
          <path d="M552 424V480L520 512H416" stroke="#13A9E3" strokeOpacity="0.72" />
        </g>

        <rect x="500" y="320" width="104" height="104" rx="14" fill="#13A9E3" fillOpacity="0.06" stroke="#13A9E3" strokeOpacity="0.78" strokeWidth="1.5" />
        <rect x="524" y="344" width="56" height="56" rx="8" fill="#06AC6A" fillOpacity="0.05" stroke="#06AC6A" strokeOpacity="0.9" strokeWidth="1.5" />
        <circle cx="552" cy="372" r="15" fill="none" stroke="#06AC6A" strokeOpacity="0.42" strokeWidth="1.5" />
        <circle cx="552" cy="372" r="5.5" fill="#06AC6A" />

        <g fill="#041b17" strokeWidth="1.5">
          <circle cx="388" cy="220" r="5" stroke="#06AC6A" />
          <circle cx="648" cy="232" r="5" stroke="#13A9E3" />
          <circle cx="356" cy="444" r="5" stroke="#13A9E3" />
          <circle cx="512" cy="682" r="5" stroke="#06AC6A" />
          <circle cx="416" cy="512" r="5" stroke="#13A9E3" />
        </g>
        <g fill="#eafff7">
          <circle cx="388" cy="220" r="1.8" />
          <circle cx="648" cy="232" r="1.8" />
          <circle cx="356" cy="444" r="1.8" />
          <circle cx="512" cy="682" r="1.8" />
          <circle cx="416" cy="512" r="1.8" />
        </g>
        <circle cx="628" cy="388" r="3" fill="#06AC6A" />
      </svg>

      <svg
        className="ctf-auth-circuit-mobile"
        viewBox="0 0 220 120"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        <g fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M132 56H108L86 34H26" stroke="#06AC6A" strokeOpacity="0.9" />
          <path d="M176 62H198V94" stroke="#13A9E3" strokeOpacity="0.85" />
          <path d="M154 84V102H116" stroke="#13A9E3" strokeOpacity="0.6" />
        </g>
        <rect x="132" y="40" width="44" height="44" rx="7" fill="#13A9E3" fillOpacity="0.08" stroke="#13A9E3" strokeOpacity="0.85" strokeWidth="1.5" />
        <rect x="144" y="52" width="20" height="20" rx="4" fill="none" stroke="#06AC6A" strokeOpacity="0.95" strokeWidth="1.5" />
        <circle cx="154" cy="62" r="2.5" fill="#06AC6A" />
        <g fill="#041b17" strokeWidth="1.5">
          <circle cx="26" cy="34" r="4.5" stroke="#06AC6A" />
          <circle cx="198" cy="98" r="4.5" stroke="#13A9E3" />
          <circle cx="116" cy="102" r="4.5" stroke="#13A9E3" />
        </g>
        <g fill="#eafff7">
          <circle cx="26" cy="34" r="1.6" />
          <circle cx="198" cy="98" r="1.6" />
          <circle cx="116" cy="102" r="1.6" />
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
