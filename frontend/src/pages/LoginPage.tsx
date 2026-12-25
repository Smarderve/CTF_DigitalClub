import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout } from "../components/Layout";

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type LoginFieldErrors = {
  identifier?: string;
  password?: string;
};

function validateLogin(identifierValue: string, passwordValue: string): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const identifier = identifierValue.trim();
  if (!identifier) {
    errors.identifier = "Enter your username or email address.";
  } else if (identifier.includes("@") && !EMAIL_FORMAT.test(identifier)) {
    errors.identifier = "Enter a valid email address.";
  }
  if (!passwordValue) {
    errors.password = "Enter your password.";
  }
  return errors;
}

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
  const [errors, setErrors] = useState<LoginFieldErrors>({});

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const nextErrors = validateLogin(identifier, password);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const result = await login(identifier.trim(), password);
      if (result.mfaRequired) {
        navigate("/mfa", { replace: true });
      } else {
        navigate(incoming.from && incoming.from !== "/login" ? incoming.from : "/", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 0 || err.code === "NETWORK_ERROR") {
          setError("Cannot reach the server. Check your connection and try again.");
        } else if (err.status >= 500 || err.code === "SERVICE_UNAVAILABLE") {
          setError("The service is temporarily unavailable. Wait a moment and try again.");
        } else if (err.code === "VALIDATION_ERROR") {
          const fields = fieldErrors(err);
          const nextFieldErrors: LoginFieldErrors = {};
          const identifierMessage = fields.identifier?.[0];
          const passwordMessage = fields.password?.[0];
          if (identifierMessage) nextFieldErrors.identifier = identifierMessage;
          if (passwordMessage) nextFieldErrors.password = passwordMessage;
          setErrors(nextFieldErrors);
          if (!identifierMessage && !passwordMessage) {
            setError("Check your sign-in details and try again.");
          }
        } else if (err.code === "INVALID_CREDENTIALS") {
          setError("Incorrect username, email or password.");
        } else if (err.code === "RATE_LIMITED") {
          setError("Too many failed attempts. Wait a few minutes before trying again.");
        } else if (err.code === "CSRF_FAILED") {
          setError("Your security token expired. Submit the form again.");
        } else if (err.code === "ACCOUNT_INACTIVE") {
          setError("This account is not active. Contact the organisers.");
        } else {
          setError("Sign in could not be completed. Try again.");
        }
      } else {
        setError("Cannot reach the server. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout title="Welcome back">
      <form className="ctf-form ctf-login" onSubmit={handleSubmit} noValidate>
        {incoming.notice && !error && (
          <div className="alert alert-success" role="status">
            {incoming.notice}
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
            aria-invalid={Boolean(errors.identifier)}
            aria-describedby={errors.identifier ? "login_identifier_error" : undefined}
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              if (errors.identifier) setErrors((current) => ({ ...current, identifier: undefined }));
              if (error) setError(null);
            }}
          />
          {errors.identifier && (
            <p className="field-error" id="login_identifier_error" role="alert">
              {errors.identifier}
            </p>
          )}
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
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "login_password_error" : undefined}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errors.password) setErrors((current) => ({ ...current, password: undefined }));
                if (error) setError(null);
              }}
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
          {errors.password && (
            <p className="field-error" id="login_password_error" role="alert">
              {errors.password}
            </p>
          )}
        </div>

        {error && (
          <div className="alert alert-error ctf-login-error" role="alert">
            {error}
          </div>
        )}

        <button className="ctf-submit ctf-submit-full" type="submit" disabled={submitting}>
          {submitting ? "Signing in…" : "Sign in"}
        </button>

        <p className="ctf-auth-switch-bottom">
          New to the competition? <Link to="/register">Create an account</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
