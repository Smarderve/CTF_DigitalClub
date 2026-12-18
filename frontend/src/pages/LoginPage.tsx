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
    <AuthLayout
      title="Welcome back"
      intro="Sign in with your email address or username to continue to the competition platform."
    >
      <form className="form-panel dc-form" onSubmit={handleSubmit} noValidate>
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
          <label htmlFor="login_identifier">
            Email or username <span className="req" aria-hidden="true">*</span>
          </label>
          <input
            id="login_identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Enter your email or username"
            required
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </div>

        <div className="field">
          <label htmlFor="login_password">
            Password <span className="req" aria-hidden="true">*</span>
          </label>
          <div className="password-field">
            <input
              id="login_password"
              name="password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="Enter your password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="password-toggle"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <button className="button button-full button-lg" type="submit" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign In"}
        </button>

        <p className="form-note">
          Administrator accounts must complete TOTP multi-factor authentication. Failed sign-in attempts are rate
          limited and audited.
        </p>
        <p className="form-switch">
          New to the competition? <Link to="/register">Create an account</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
