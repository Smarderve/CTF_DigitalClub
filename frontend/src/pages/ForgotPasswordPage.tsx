import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import { AuthLayout } from "../components/Layout";

const EMAIL_FORMAT = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ForgotPasswordPage() {
  const [identifier, setIdentifier] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [sentMessage, setSentMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setFieldError(null);
    setSentMessage(null);
    const cleaned = identifier.trim();
    if (!cleaned) {
      setFieldError("Enter your username or email address.");
      return;
    }
    if (cleaned.includes("@") && !EMAIL_FORMAT.test(cleaned)) {
      setFieldError("Enter a valid email address.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await api.forgotPassword(cleaned);
      setIdentifier("");
      setSentMessage(
        result.message ||
          "If an account matches those details, a password reset link has been sent. Check your email.",
      );
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = fieldErrors(err);
        setFieldError(fields.identifier?.[0] ?? fields.email?.[0] ?? null);
        if (err.status === 0 || err.code === "NETWORK_ERROR") {
          setError("Unable to connect. Please try again.");
        } else if (err.status >= 500) {
          setError("The service is temporarily unavailable. Wait a moment and try again.");
        } else if (err.code === "RATE_LIMITED") {
          setError("Too many requests. Wait a few minutes before trying again.");
        } else {
          setError(err.message || "The request could not be completed. Try again.");
        }
      } else {
        setError("Unable to connect. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Forgot your password?"
      intro="Enter your account username or email address. We will send reset instructions to the email address on the account."
    >
      <form className="form-panel" onSubmit={handleSubmit} noValidate>
        <div className="form-head">
          <p className="eyebrow">Account recovery</p>
          <h2>Reset your password</h2>
        </div>

        {sentMessage && (
          <div className="alert alert-success" role="status">
            {sentMessage}
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <div className="field">
          <label htmlFor="forgot_identifier">Username or email address</label>
          <input
            id="forgot_identifier"
            name="identifier"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={254}
            required
            value={identifier}
            onChange={(event) => {
              setIdentifier(event.target.value);
              if (fieldError) setFieldError(null);
              if (error) setError(null);
            }}
            aria-invalid={Boolean(fieldError)}
            aria-describedby={fieldError ? "forgot_identifier_error" : undefined}
          />
          {fieldError && (
            <p className="field-error" id="forgot_identifier_error" role="alert">
              {fieldError}
            </p>
          )}
        </div>

        <button className="button button-full" type="submit" disabled={submitting}>
          {submitting ? "Sending…" : "Send reset instructions"}
        </button>

        <div className="form-foot">
          <Link to="/login">Back to login</Link>
        </div>
      </form>
    </AuthLayout>
  );
}
