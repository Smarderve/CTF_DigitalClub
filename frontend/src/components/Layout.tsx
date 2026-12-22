import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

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
        <svg
          className="ctf-auth-composition"
          viewBox="0 0 640 900"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="ctfAuthLine" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.72" />
              <stop offset="0.55" stopColor="#d8fff0" stopOpacity="0.3" />
              <stop offset="1" stopColor="#b8efff" stopOpacity="0.6" />
            </linearGradient>
            <radialGradient id="ctfAuthGlow" cx="0.5" cy="0.5" r="0.5">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.16" />
              <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
            <pattern id="ctfAuthDots" width="34" height="34" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1.2" fill="#ffffff" fillOpacity="0.35" />
            </pattern>
            <linearGradient id="ctfAuthArc" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffffff" stopOpacity="0.55" />
              <stop offset="1" stopColor="#b8efff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <rect width="640" height="900" fill="url(#ctfAuthDots)" opacity="0.5" />
          <circle cx="470" cy="260" r="250" fill="url(#ctfAuthGlow)" />
          <g fill="none" stroke="url(#ctfAuthArc)" strokeWidth="1.2">
            <circle cx="452" cy="286" r="196" opacity="0.55" />
            <circle cx="452" cy="286" r="232" opacity="0.32" strokeDasharray="2 9" />
            <path d="M-30 466 C128 408 214 492 342 430 S540 356 670 408" opacity="0.4" />
          </g>
          <g fill="none" stroke="url(#ctfAuthLine)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M-40 628 C120 540 180 660 320 566 S520 474 700 544" />
            <path d="M-20 734 C140 652 220 764 360 664 S540 584 680 654" opacity="0.65" />
            <path d="M76 -30 C126 180 42 312 152 470 S224 704 142 940" opacity="0.6" />
            <path d="M438 -20 C396 190 524 302 474 472 S426 724 522 940" opacity="0.55" />
            <polyline points="72,424 152,374 232,424 312,374 392,424" opacity="0.75" />
            <polyline points="126,188 206,138 286,188 366,138" opacity="0.55" />
            <path d="M54 782 h92 v-72 h82 v-56 h96" opacity="0.7" />
            <path d="M342 194 h70 v62 h88 v-48 h78" opacity="0.55" />
            <path d="M494 700 l64 36 v72 l-64 36 -64 -36 v-72 z" opacity="0.45" />
            <path d="M494 736 l34 20 v40 l-34 20 -34 -20 v-40 z" opacity="0.35" />
            <path d="M100 560 l30 -18 30 18 v36 l-30 18 -30 -18 z" opacity="0.4" />
            <path d="M18 610 h64 v-34 h46" opacity="0.42" />
            <path d="M420 318 h52 v-44 h74 v26 h52" opacity="0.4" />
            <path d="M292 786 v-42 h58 v-38" opacity="0.38" />
            <path d="M560 708 l36 21 v42" opacity="0.32" />
          </g>
          <g fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.38">
            <path d="M18 842 h96 M18 854 h58 M18 830 h34" />
            <path d="M574 134 v42 M590 134 v24 M558 134 v16" />
            <path d="M32 52 l14 8 l-14 8 l-14 -8 z" />
          </g>
          <g fill="#ffffff">
            <circle cx="152" cy="374" r="4.5" />
            <circle cx="232" cy="424" r="3.5" />
            <circle cx="312" cy="374" r="5.5" />
            <circle cx="392" cy="424" r="3.5" />
            <circle cx="206" cy="138" r="4" />
            <circle cx="286" cy="188" r="3" />
            <circle cx="366" cy="138" r="4" />
            <circle cx="152" cy="470" r="4" />
            <circle cx="474" cy="472" r="4" />
            <circle cx="324" cy="710" r="4" />
            <circle cx="428" cy="654" r="4" opacity="0.8" />
            <circle cx="494" cy="700" r="3" opacity="0.9" />
            <circle cx="494" cy="772" r="3" opacity="0.9" />
            <circle cx="18" cy="610" r="3" />
            <circle cx="598" cy="300" r="3" opacity="0.85" />
            <circle cx="350" cy="744" r="3" opacity="0.8" />
          </g>
          <g fill="none" stroke="#ffffff" strokeWidth="1" opacity="0.55">
            <circle cx="312" cy="374" r="11" />
            <circle cx="474" cy="472" r="10" />
            <circle cx="494" cy="772" r="9" />
            <circle cx="598" cy="300" r="8" />
            <circle cx="350" cy="744" r="8" />
            <circle cx="18" cy="610" r="8" />
            <path d="M544 720 l12 7 v14 l-12 7 -12 -7 v-14 z" opacity="0.5" />
            <path d="M244 396 l8 5 v9 l-8 5 -8 -5 v-9 z" opacity="0.45" />
          </g>
        </svg>
        <img
          className="ctf-auth-mark"
          src="/brand/kiut-giraffe-mark.webp"
          alt=""
          aria-hidden="true"
          width={1536}
          height={1024}
        />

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
