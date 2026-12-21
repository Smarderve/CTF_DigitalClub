import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout } from "../components/Layout";

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A10.7 10.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 4" />
      <path d="M6.4 7.5A16.6 16.6 0 0 0 2.5 12s3.5 6 9.5 6a9.9 9.9 0 0 0 4-.8" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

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
  const [showPassword, setShowPassword] = useState(false);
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
    <AuthLayout title="Welcome back">
      <form className="ctf-form ctf-login" onSubmit={handleSubmit} noValidate>
        <div className="ctf-auth-switch">
          <span>New to the competition?</span>
          <Link to="/register">Create an account</Link>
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

        <div className="ctf-field">
          <label htmlFor="login_identifier">Email or username</label>
          <input
            id="login_identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="name@example.com or username"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </div>

        <div className="ctf-field">
          <label htmlFor="login_password">Password</label>
          <div className="ctf-password">
            <input
              id="login_password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="ctf-password-toggle"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOffIcon /> : <EyeIcon />}
            </button>
          </div>
        </div>

        <button className="ctf-submit ctf-submit-full" type="submit" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </AuthLayout>
  );
}
