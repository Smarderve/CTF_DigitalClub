import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import circleAlertIcon from "@iconify-icons/lucide/circle-alert";
import xIcon from "@iconify-icons/lucide/x";
import eyeIcon from "@iconify-icons/lucide/eye";
import eyeOffIcon from "@iconify-icons/lucide/eye-off";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ApiError, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";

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
  return <Icon icon={eyeIcon as never} width={18} height={18} aria-hidden="true" />;
}

function EyeOffIcon() {
  return <Icon icon={eyeOffIcon as never} width={18} height={18} aria-hidden="true" />;
}

function LoginToast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  useEffect(() => {
    const timer = window.setTimeout(onDismiss, 7000);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);
  return createPortal(
    <div className="ctf-toast" role="alert" aria-live="assertive">
      <span className="ctf-toast-icon" aria-hidden="true">
        <Icon icon={circleAlertIcon as never} width={18} height={18} />
      </span>
      <p className="ctf-toast-message">{message}</p>
      <button type="button" className="ctf-toast-close" aria-label="Dismiss notification" onClick={onDismiss}>
        <Icon icon={xIcon as never} width={15} height={15} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}

interface LoginLocationState {
  from?: string;
  identifier?: string;
  email?: string;
  notice?: string;
}

function LoginForm() {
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
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    try {
      const notice = window.sessionStorage.getItem("kiut-ctf-session-notice");
      if (notice) {
        setSessionNotice(notice);
        window.sessionStorage.removeItem("kiut-ctf-session-notice");
      }
    } catch {
      // Session storage may be unavailable.
    }
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    const nextErrors = validateLogin(identifier, password);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      const result = await login(identifier.trim(), password);
      if (result.mfaRequired) {
        navigate("/mfa", { replace: true });
      } else if (result.session?.is_administrator) {
        navigate(result.session.must_change_password ? "/change-password" : "/admin", { replace: true });
      } else {
        navigate(incoming.from && incoming.from !== "/login" ? incoming.from : "/", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status >= 400 && err.status < 500) {
          setPassword("");
          setShowPassword(false);
        }
        if (err.status === 0 || err.code === "NETWORK_ERROR") {
          setError("Unable to connect. Please try again.");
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
            setError("Check your login details and try again.");
          }
        } else if (err.code === "INVALID_CREDENTIALS") {
          setError(err.message || "Incorrect username or password.");
        } else if (err.code === "RATE_LIMITED") {
          setError("Too many failed attempts. Wait a few minutes before trying again.");
        } else if (err.code === "CSRF_FAILED") {
          setError("Your security token expired. Submit the form again.");
        } else if (err.code === "ACCOUNT_INACTIVE") {
          setError("This account is not active. Contact the organisers.");
        } else {
          setError("Login could not be completed. Try again.");
        }
      } else {
        setError("Unable to connect. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      {error && <LoginToast message={error} onDismiss={() => setError(null)} />}
      <form className="ctf-form ctf-login" onSubmit={handleSubmit} noValidate>
        {(incoming.notice || sessionNotice) && !error && (
          <div className="ctf-login-notice" role="status">
            {incoming.notice || sessionNotice}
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
              maxLength={1024}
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

        <button className="ctf-submit ctf-submit-full" type="submit" disabled={submitting}>
          {submitting ? "Logging in…" : "Login"}
        </button>

        <p className="ctf-auth-forgot">
          <Link to="/forgot-password">Forgot password?</Link>
        </p>

        <p className="ctf-auth-switch-bottom">
          Don't have an account? <Link to="/register">Register</Link>
        </p>
      </form>
    </>
  );
}

export default function LoginPage() {
  return (
    <div className="ctf-auth-content" data-auth-page="login">
      <div className="ctf-auth-form-wrap">
        <header className="ctf-auth-head">
          <h1>Welcome back</h1>
        </header>
        <div className="ctf-auth-body">
          <LoginForm />
        </div>
      </div>
    </div>
  );
}
