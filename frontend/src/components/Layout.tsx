import { useState, type ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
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
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}

export function TopBar({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);

  return (
    <header className="topbar-shell">
      <div className="topbar">
        <Link to="/" className="brand-link" aria-label="KIUT Cyber CTF home">
          <BrandMark />
        </Link>
        <nav className="topnav" aria-label="Primary">
          {children}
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
          <div className="mobile-nav-inner">{children}</div>
        </nav>
      )}
    </header>
  );
}

function FooterContour() {
  return (
    <div className="footer-contour" aria-hidden="true">
      <svg viewBox="0 0 1440 120" preserveAspectRatio="none" fill="none">
        <path
          d="M0 82 C 230 18 420 112 720 62 C 980 20 1210 96 1440 40"
          stroke="rgb(var(--brand-green))"
          strokeOpacity="0.55"
          strokeWidth="1.3"
          className="line-draw"
        />
        <path
          d="M0 82 C 230 18 420 112 720 62 C 980 20 1210 96 1440 40"
          stroke="rgb(var(--brand-blue))"
          strokeOpacity="0.65"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeDasharray="5 10"
          className="line-flow"
        />
      </svg>
    </div>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <FooterContour />
      <div className="footer-inner">
        <div className="footer-brand">
          <img
            src="/brand/kiut-digital-club-logo.png"
            alt="KIUT Digital Club"
            width={960}
            height={633}
            className="footer-logo"
          />
          <p>
            KIUT Cyber CTF is the competition platform of KIUT Digital Club. Events, university places and participant
            applications are managed here.
          </p>
        </div>
        <div className="footer-columns">
          <nav aria-label="Platform">
            <p className="footer-title">Platform</p>
            <Link to="/events">Events</Link>
            <Link to="/applications">My applications</Link>
            <Link to="/notifications">Notifications</Link>
          </nav>
          <nav aria-label="Account">
            <p className="footer-title">Account</p>
            <Link to="/">Account overview</Link>
            <Link to="/admin">Administration</Link>
            <Link to="/login">Sign in</Link>
          </nav>
        </div>
      </div>
      <div className="footer-base">
        <p>© 2026 KIUT Digital Club · Cyber CTF</p>
        <p>Competition platform · Individual competition</p>
      </div>
    </footer>
  );
}

function PageArt() {
  return (
    <div className="page-art" aria-hidden="true">
      <svg viewBox="0 0 1440 420" preserveAspectRatio="none" fill="none">
        <path
          d="M-20 300 C 180 250 300 120 520 130 C 730 140 780 260 1000 226 C 1180 198 1270 92 1460 76"
          stroke="rgb(var(--brand-green))"
          strokeOpacity="0.3"
          strokeWidth="1.5"
          className="line-draw"
        />
        <path
          d="M-20 350 C 220 302 340 170 560 178 C 770 186 830 308 1040 270 C 1210 240 1300 140 1460 132"
          stroke="rgb(var(--brand-blue))"
          strokeOpacity="0.28"
          strokeWidth="1.2"
          className="line-flow"
        />
        <path d="M1030 78h120v86h-120z" stroke="rgb(var(--brand-green))" strokeOpacity="0.28" strokeWidth="1.2" />
        <path d="M1030 106h20M1162 136h20M1080 78V96" stroke="rgb(var(--brand-blue))" strokeOpacity="0.4" strokeWidth="1.2" />
        <circle cx="1088" cy="170" r="34" stroke="rgb(var(--brand-blue))" strokeOpacity="0.26" strokeWidth="1.2" className="art-float" />
        <circle cx="1088" cy="170" r="3" fill="rgb(var(--brand-green))" fillOpacity="0.7" />
        <circle cx="520" cy="130" r="4" fill="rgb(var(--brand-green))" fillOpacity="0.7" />
        <circle cx="520" cy="130" r="11" stroke="rgb(var(--brand-green))" strokeOpacity="0.3" strokeWidth="1" />
        <circle cx="1000" cy="226" r="3.5" fill="rgb(var(--brand-blue))" fillOpacity="0.7" />
      </svg>
    </div>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="site-shell">
      <main className="page" id="main">
        <PageArt />
        <div className="page-inner">{children}</div>
      </main>
      <SiteFooter />
    </div>
  );
}

function AuthArt() {
  return (
    <div className="auth-art" aria-hidden="true">
      <svg viewBox="0 0 620 420" fill="none">
        <path
          d="M-30 310 C 130 270 190 120 360 140 C 490 156 540 260 670 214"
          stroke="rgb(var(--brand-green))"
          strokeOpacity="0.45"
          strokeWidth="1.6"
          className="line-draw"
        />
        <path
          d="M-30 352 C 150 318 230 170 400 184 C 530 194 575 286 670 252"
          stroke="rgb(var(--brand-blue))"
          strokeOpacity="0.42"
          strokeWidth="1.3"
          className="line-flow"
        />
        <circle cx="430" cy="112" r="52" stroke="rgb(var(--brand-blue))" strokeOpacity="0.36" strokeWidth="1.2" className="art-float" />
        <circle cx="430" cy="112" r="24" stroke="rgb(var(--brand-green))" strokeOpacity="0.5" strokeWidth="1.2" />
        <circle cx="430" cy="112" r="3.5" fill="rgb(var(--brand-green))" />
        <path d="M92 86h148v96H92z" stroke="rgb(var(--brand-green))" strokeOpacity="0.3" strokeWidth="1.2" />
        <path d="M92 112h24M216 158h24M120 86v16" stroke="rgb(var(--brand-blue))" strokeOpacity="0.45" strokeWidth="1.2" />
        <circle cx="360" cy="140" r="4" fill="rgb(var(--brand-green))" />
        <circle cx="360" cy="140" r="11" stroke="rgb(var(--brand-green))" strokeOpacity="0.35" strokeWidth="1" />
      </svg>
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
        <AuthArt />
        <Link to="/" className="brand-link auth-brand" aria-label="KIUT Cyber CTF home">
          <BrandMark />
        </Link>
        <div className="auth-aside-copy">
          <p className="eyebrow">Competition platform</p>
          <h1>{title}</h1>
          <p className="aside-copy">{intro}</p>
          {aside}
        </div>
        <p className="aside-foot">KIUT Digital Club · Individual competition · Secure by design</p>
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
