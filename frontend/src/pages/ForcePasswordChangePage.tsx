import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout, FieldError } from "../components/Layout";
import { PASSWORD_HINT, validatePasswordClient } from "../passwordValidation";

export default function ForcePasswordChangePage() {
  const { refreshSession, logout } = useAuth();
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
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
          <input
            id="force_current_password"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            aria-invalid={Boolean(errors.current_password)}
          />
          <FieldError messages={errors.current_password} />
        </div>
        <div className="field">
          <label htmlFor="force_new_password">New password</label>
          <input
            id="force_new_password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            aria-invalid={Boolean(errors.new_password)}
          />
          <FieldError messages={errors.new_password} />
        </div>
        <div className="field">
          <label htmlFor="force_confirm_password">Confirm new password</label>
          <input
            id="force_confirm_password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            value={newPasswordConfirm}
            onChange={(event) => setNewPasswordConfirm(event.target.value)}
            aria-invalid={Boolean(errors.new_password_confirm)}
          />
          <FieldError messages={errors.new_password_confirm} />
        </div>
        <button className="button button-full" type="submit" disabled={submitting}>
          {submitting ? "Changing password…" : "Change password and continue"}
        </button>
        <div className="form-foot">
          <button type="button" className="link-button" onClick={() => void handleSignOut()}>
            Sign out
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
