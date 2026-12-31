import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout, FieldError } from "../components/Layout";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import { PASSWORD_HINT, validatePasswordClient } from "../passwordValidation";

function EyeIcon({ off = false }: { off?: boolean }) {
  return off ? (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A10.7 10.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 4" />
      <path d="M6.4 7.5A16.6 16.6 0 0 0 2.5 12s3.5 6 9.5 6a9.9 9.9 0 0 0 4-.8" />
      <path d="M9.9 9.9a4.2 4.2 0 0 0 4.2 4.2" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function ForcePasswordChangePage() {
  const { refreshSession, logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setError(null);
    setErrors({});
    const clientErrors = validatePasswordClient(newPassword);
    if (clientErrors.length > 0) {
      setError(clientErrors.join(" "));
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setError("The new passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await api.changePassword(currentPassword, newPassword, newPasswordConfirm);
      setCurrentPassword("");
      setNewPassword("");
      setNewPasswordConfirm("");
      await refreshSession();
      navigate("/admin", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(fieldErrors(err));
        setError(err.message);
      } else {
        setError("Password could not be changed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <AuthLayout
      title="Change your temporary password."
      intro="Your administrator account was created with a temporary password. Choose a new password before you continue to the administrator dashboard."
    >
      <form className="form-panel" onSubmit={handleSubmit} noValidate>
        <div className="form-head">
          <p className="eyebrow">Administrator security</p>
          <h2>Set a new password</h2>
          <p className="muted">{PASSWORD_HINT}</p>
        </div>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        <div className="field">
          <label htmlFor="force_current_password">Temporary password</label>
          <div className="ctf-password">
            <input
              id="force_current_password"
              type={showCurrentPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              maxLength={1024}
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              aria-invalid={Boolean(errors.current_password)}
            />
            <button
              type="button"
              className="ctf-password-toggle"
              onClick={() => setShowCurrentPassword((value) => !value)}
              aria-label={showCurrentPassword ? "Hide temporary password" : "Show temporary password"}
              aria-pressed={showCurrentPassword}
            >
              <EyeIcon off={showCurrentPassword} />
            </button>
          </div>
          <FieldError messages={errors.current_password} />
        </div>
        <div className="field">
          <label htmlFor="force_new_password">New password</label>
          <div className="ctf-password">
            <input
              id="force_new_password"
              type={showNewPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              minLength={15}
              maxLength={1024}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              aria-invalid={Boolean(errors.new_password)}
            />
            <button
              type="button"
              className="ctf-password-toggle"
              onClick={() => setShowNewPassword((value) => !value)}
              aria-label={showNewPassword ? "Hide new password" : "Show new password"}
              aria-pressed={showNewPassword}
            >
              <EyeIcon off={showNewPassword} />
            </button>
          </div>
          <PasswordStrengthMeter password={newPassword} />
          <FieldError messages={errors.new_password} />
        </div>
        <div className="field">
          <label htmlFor="force_confirm_password">Confirm new password</label>
          <div className="ctf-password">
            <input
              id="force_confirm_password"
              type={showConfirmPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              minLength={15}
              maxLength={1024}
              value={newPasswordConfirm}
              onChange={(event) => setNewPasswordConfirm(event.target.value)}
              aria-invalid={Boolean(errors.new_password_confirm)}
            />
            <button
              type="button"
              className="ctf-password-toggle"
              onClick={() => setShowConfirmPassword((value) => !value)}
              aria-label={showConfirmPassword ? "Hide confirm password" : "Show confirm password"}
              aria-pressed={showConfirmPassword}
            >
              <EyeIcon off={showConfirmPassword} />
            </button>
          </div>
          <FieldError messages={errors.new_password_confirm} />
        </div>
        <button className="button button-full" type="submit" disabled={submitting}>
          {submitting ? "Changing password…" : "Change password and continue"}
        </button>
        <div className="form-foot">
          <button type="button" className="link-button" onClick={() => void handleSignOut()}>
            Log out
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
