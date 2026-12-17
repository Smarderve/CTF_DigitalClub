import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout } from "../components/Layout";

interface LoginLocationState {
  from?: string;
  identifier?: string;
  email?: string;
  notice?: string;
}

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const incoming = (location.state as LoginLocationState | null) ?? {};
  const [identifier, setIdentifier] = useState(incoming.identifier ?? incoming.email ?? "");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result = await login(identifier, password);
      if (result.mfaRequired) {
        navigate("/mfa", { replace: true });
      } else {
        navigate(incoming.from && incoming.from !== "/login" ? incoming.from : "/", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "CSRF_FAILED") {
          setError("Your security token expired. Submit the form again.");
        } else if (err.code === "RATE_LIMITED") {
          setError("Too many failed attempts. Wait a few minutes before trying again.");
        } else {
          setError(err.message);
        }
      } else {
        setError("Sign in could not be completed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Sign in to compete."
      intro="Use your username or email address and your password. Sessions are held on the server and never stored in browser storage."
      aside={
        <ul className="aside-list">
          <li>Session cookies are HTTP-only and SameSite=Lax.</li>
          <li>Administrator accounts must complete TOTP multi-factor authentication.</li>
          <li>Failed logins are rate limited and audited.</li>
        </ul>
      }
    >
      <form className="form-panel" onSubmit={handleSubmit} noValidate>
        <div className="form-head">
          <p className="eyebrow">Account access</p>
          <h2>Sign in</h2>
          <p className="muted">
            New here? <Link to="/register">Create an account</Link>.
          </p>
        </div>

        {incoming.notice && !error && (
          <div className="alert alert-success" role="status">
            {incoming.notice}
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="field">
          <label htmlFor="login_identifier">Username or Email</label>
          <input
            id="login_identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="login_password">Password</label>
          <input
            id="login_password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>

        <button className="button button-full" type="submit" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
