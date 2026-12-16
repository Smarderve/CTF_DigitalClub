import type { ReactNode } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";

export function BrandMark() {
  return (
    <div className="brand">
      <span className="brand-mark" aria-hidden="true">
        K//
      </span>
      <span className="brand-text">
        <strong>KIUT Cyber CTF</strong>
        <small>Digital Club</small>
      </span>
    </div>
  );
}

export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="topbar">
      <Link to="/" className="brand-link" aria-label="KIUT Cyber CTF home">
        <BrandMark />
      </Link>
      <nav className="topnav" aria-label="Primary">
        {children}
      </nav>
    </header>
  );
}

export function PageShell({ children }: { children: ReactNode }) {
  return (
    <div className="page">
      <div className="page-inner">{children}</div>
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
        <BrandMark />
        <p className="eyebrow">Competition platform</p>
        <h1>{title}</h1>
        <p className="aside-copy">{intro}</p>
        {aside}
        <p className="aside-foot">KIUT Digital Club · Individual competition · Secure by design</p>
      </aside>
      <main className="auth-main">{children}</main>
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
      <p>{message ?? "This page needs a permission that your account does not hold. If you think this is a mistake, contact the competition organisers."}</p>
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
