import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import { FieldError, PageShell, TopBar } from "../components/Layout";
import { PASSWORD_HINT } from "../passwordValidation";

const categoryLabels: Record<string, string> = {
  COMPETITOR: "Competitor",
  GUEST: "Guest",
  ADMINISTRATOR: "Administrator",
};

export default function HomePage() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState<string | null>(null);
  const [changeErrors, setChangeErrors] = useState<Record<string, string[]>>({});
  const [changeSuccess, setChangeSuccess] = useState<string | null>(null);

  if (!session) return null;

  async function handleLogout() {
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
      navigate("/login", { replace: true });
    } catch (err) {
      setLogoutError(err instanceof ApiError ? err.message : "Sign out could not be completed.");
    } finally {
      setLoggingOut(false);
    }
  }

  async function handlePasswordChange(event: FormEvent) {
    event.preventDefault();
    setChanging(true);
    setChangeError(null);
    setChangeErrors({});
    setChangeSuccess(null);
    try {
      await api.changePassword(currentPassword, newPassword, newPasswordConfirm);
      setCurrentPassword("");
      setNewPassword("");
      setNewPasswordConfirm("");
      setChangeSuccess("Password changed. Other sessions for this account have been signed out.");
    } catch (err) {
      if (err instanceof ApiError) {
        setChangeErrors(fieldErrors(err));
        setChangeError(err.message);
      } else {
        setChangeError("Password could not be changed. Try again.");
      }
    } finally {
      setChanging(false);
    }
  }

  return (
    <>
      <TopBar>
        <Link to="/events">Events</Link>
        <Link to="/applications">My applications</Link>
        <Link to="/notifications">Notifications</Link>
        <span className="nav-session">{session.user.email}</span>
        {session.is_administrator && <Link to="/admin">Admin access</Link>}
        <button type="button" className="button button-small button-quiet" onClick={handleLogout} disabled={loggingOut}>
          {loggingOut ? "Signing out…" : "Sign out"}
        </button>
      </TopBar>
      <PageShell>
        <section className="landing-head">
          <p className="eyebrow">Authenticated session</p>
          <h1>Welcome, {session.user.full_name}.</h1>
          <p className="lead">
            You are signed in as a <strong>{categoryLabels[session.user.account_category] ?? session.user.account_category}</strong>.
            Browse published events to check availability and apply. Challenges, scoring and leaderboards arrive in
            later milestones.
          </p>
          <div className="actions">
            <Link className="button" to="/events">
              Browse events
            </Link>
            <Link className="button button-secondary" to="/applications">
              My applications
            </Link>
            <Link className="button button-secondary" to="/notifications">
              Notifications
            </Link>
          </div>
          {logoutError && (
            <div className="alert alert-error" role="alert">
              {logoutError}
            </div>
          )}
        </section>

        <div className="landing-grid">
          <section className="section-block" aria-labelledby="account-heading">
            <div className="section-head">
              <h2 id="account-heading">Account</h2>
              <span className="status-pill">{session.user.account_category}</span>
            </div>
            <dl className="details">
              <div>
                <dt>Full name</dt>
                <dd>{session.user.full_name}</dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>{session.user.email}</dd>
              </div>
              <div>
                <dt>University</dt>
                <dd>{session.university ? `${session.university.short_name} — ${session.university.name}` : "Not set"}</dd>
              </div>
              {session.user.account_category === "COMPETITOR" && (
                <div>
                  <dt>Student ID / registration number</dt>
                  <dd>{session.registration_number}</dd>
                </div>
              )}
              <div>
                <dt>Session</dt>
                <dd>Server-side session cookie · MFA {session.mfa_enabled ? "enabled" : "not required"}</dd>
              </div>
            </dl>
            {session.is_administrator && (
              <div className="admin-summary">
                <h3>Administrator access</h3>
                <p className="muted">Your role bundles and permission codes come from the server. The backend enforces every check.</p>
                <p className="label-line">Roles</p>
                <div className="chip-row">
                  {session.roles.length > 0 ? session.roles.map((role) => <code key={role}>{role}</code>) : <span className="muted">No role bundle</span>}
                </div>
                <p className="label-line">Permission codes</p>
                <div className="chip-row">
                  {session.permissions.map((code) => (
                    <code key={code}>{code}</code>
                  ))}
                </div>
                <Link className="button button-secondary" to="/admin">
                  Open access overview
                </Link>
              </div>
            )}
          </section>

          <section className="section-block" aria-labelledby="password-heading">
            <div className="section-head">
              <h2 id="password-heading">Change password</h2>
            </div>
            <p className="muted">Changing your password signs out every other active session for this account.</p>
            <form className="stack-form" onSubmit={handlePasswordChange}>
              {changeSuccess && (
                <div className="alert alert-success" role="status">
                  {changeSuccess}
                </div>
              )}
              {changeError && (
                <div className="alert alert-error" role="alert">
                  {changeError}
                </div>
              )}
              <div className="field">
                <label htmlFor="current_password">Current password</label>
                <input
                  id="current_password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                <FieldError messages={changeErrors.current_password} />
              </div>
              <div className="field">
                <label htmlFor="new_password">New password</label>
                <input
                  id="new_password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <p className="hint">{PASSWORD_HINT}</p>
                <FieldError messages={changeErrors.new_password} />
              </div>
              <div className="field">
                <label htmlFor="new_password_confirm">Confirm new password</label>
                <input
                  id="new_password_confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  value={newPasswordConfirm}
                  onChange={(e) => setNewPasswordConfirm(e.target.value)}
                />
                <FieldError messages={changeErrors.new_password_confirm} />
              </div>
              <button className="button" type="submit" disabled={changing}>
                {changing ? "Changing password…" : "Change password"}
              </button>
            </form>
          </section>
        </div>
      </PageShell>
    </>
  );
}
