import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import { AuthLayout, FieldError } from "../components/Layout";
import { PASSWORD_HINT, validatePasswordClient } from "../passwordValidation";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";

export default function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [token] = useState(() => searchParams.get("token") ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (searchParams.has("token")) navigate("/reset-password", { replace: true });
  }, [navigate, searchParams]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting || done) return;
    setError(null);
    setErrors({});
    if (!token) {
      setError("This reset link is incomplete. Request a new password reset email.");
      return;
    }
    const clientErrors = validatePasswordClient(newPassword);
    if (clientErrors.length > 0) {
      setErrors({ new_password: clientErrors });
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setErrors({ new_password_confirm: ["The passwords do not match."] });
      return;
    }
    setSubmitting(true);
    try {
      await api.resetPassword(token, newPassword, newPasswordConfirm);
      setNewPassword("");
      setNewPasswordConfirm("");
      setDone(true);
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = fieldErrors(err);
        setErrors(fields);
        if (err.status === 0 || err.code === "NETWORK_ERROR") {
          setError("Unable to connect. Please try again.");
        } else if (err.status >= 500) {
          setError("The service is temporarily unavailable. Wait a moment and try again.");
        } else {
          setError(err.message || "The password could not be reset. Request a new link.");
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
      title="Choose a new password."
      intro="Reset links expire quickly and work once. Choose a strong password you do not use on another website."
    >
      <form className="form-panel" onSubmit={handleSubmit} noValidate>
        <div className="form-head">
          <p className="eyebrow">Account recovery</p>
          <h2>Set a new password</h2>
          <p className="muted">{PASSWORD_HINT}</p>
        </div>

        {done && (
          <div className="alert alert-success" role="status">
            Your password was reset and other sessions were signed out. You can login with your new password.
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {!done && (
          <>
            <div className="field">
              <label htmlFor="reset_password">New password</label>
              <input
                id="reset_password"
                name="new_password"
                type="password"
                autoComplete="new-password"
                required
                minLength={15}
                maxLength={1024}
                value={newPassword}
                onChange={(event) => {
                  setNewPassword(event.target.value);
                  if (errors.new_password) setErrors((current) => ({ ...current, new_password: [] }));
                  if (error) setError(null);
                }}
                aria-invalid={Boolean(errors.new_password?.length)}
              />
              <PasswordStrengthMeter password={newPassword} />
              <FieldError messages={errors.new_password} />
            </div>
            <div className="field">
              <label htmlFor="reset_password_confirm">Confirm new password</label>
              <input
                id="reset_password_confirm"
                name="new_password_confirm"
                type="password"
                autoComplete="new-password"
                required
                minLength={15}
                maxLength={1024}
                value={newPasswordConfirm}
                onChange={(event) => {
                  setNewPasswordConfirm(event.target.value);
                  if (errors.new_password_confirm) setErrors((current) => ({ ...current, new_password_confirm: [] }));
                  if (error) setError(null);
                }}
                aria-invalid={Boolean(errors.new_password_confirm?.length)}
              />
              <FieldError messages={errors.new_password_confirm} />
            </div>
            <button className="button button-full" type="submit" disabled={submitting || !token}>
              {submitting ? "Resetting password…" : "Reset password"}
            </button>
          </>
        )}

        <div className="form-foot">
          <Link to="/login">Back to login</Link>
          {!done && (
            <>
              {" · "}
              <Link to="/forgot-password">Request a new link</Link>
            </>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
