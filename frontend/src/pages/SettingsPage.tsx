import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, fieldErrors } from "../api/client";
import type { DashboardData } from "../api/types";
import AppShell from "../components/AppShell";
import { FieldError } from "../components/Layout";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import { errorMessage } from "../format";
import { validatePasswordClient } from "../passwordValidation";
import { useTheme, type Theme } from "../theme";

const THEME_OPTIONS: Array<{ value: Theme; label: string }> = [
  { value: "clean", label: "Light" },
  { value: "night", label: "Dark" },
];

export default function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [savingPreference, setSavingPreference] = useState(false);
  const [preferenceNotice, setPreferenceNotice] = useState<string | null>(null);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string[]>>({});
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setData(await api.getDashboard());
    } catch (err) {
      setLoadError(errorMessage(err, "Your settings could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handlePreferenceChange(optOut: boolean) {
    setSavingPreference(true);
    setPreferenceNotice(null);
    setPreferenceError(null);
    try {
      const result = await api.updatePreferences(optOut);
      setData((current) => (current ? { ...current, public_listing_opt_out: result.public_listing_opt_out } : current));
      setPreferenceNotice(
        result.public_listing_opt_out
          ? "You are hidden from public listings and the public solve feed."
          : "You are listed publicly by username and university.",
      );
    } catch (err) {
      setPreferenceError(errorMessage(err, "Your preference could not be saved."));
    } finally {
      setSavingPreference(false);
    }
  }

  async function handlePasswordChange(event: FormEvent) {
    event.preventDefault();
    setChangingPassword(true);
    setPasswordError(null);
    setPasswordErrors({});
    setPasswordNotice(null);
    const clientErrors = validatePasswordClient(newPassword);
    if (clientErrors.length > 0) {
      setPasswordError(clientErrors.join(" "));
      setChangingPassword(false);
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setPasswordError("The new passwords do not match.");
      setChangingPassword(false);
      return;
    }
    try {
      await api.changePassword(currentPassword, newPassword, newPasswordConfirm);
      setCurrentPassword("");
      setNewPassword("");
      setNewPasswordConfirm("");
      setPasswordNotice("Password changed. Your other sessions were signed out.");
    } catch (err) {
      if (err instanceof ApiError) {
        setPasswordErrors(fieldErrors(err));
        setPasswordError(err.message);
      } else {
        setPasswordError("Password could not be changed. Try again.");
      }
    } finally {
      setChangingPassword(false);
    }
  }

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>Settings</h1>
      </header>

      {loading && (
        <div className="ctf-card" role="status">
          <div className="ctf-card-body">
            <p className="ctf-muted">Loading settings…</p>
          </div>
        </div>
      )}

      {!loading && loadError && !data && (
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h2>Settings unavailable</h2>
            <p className="ctf-muted">{loadError}</p>
            <button type="button" className="button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        </div>
      )}

      {data && (
        <div className="ctf-dash-grid ctf-settings-grid">
          <div className="ctf-dash-col">
            <section className="ctf-card" aria-labelledby="settings-profile-heading">
              <div className="ctf-card-head">
                <h2 id="settings-profile-heading">Profile</h2>
              </div>
              <div className="ctf-card-body">
                <dl className="ctf-details">
                  <div>
                    <dt>Username</dt>
                    <dd>@{data.username}</dd>
                  </div>
                  <div>
                    <dt>Full name</dt>
                    <dd>{data.full_name}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{data.email || "Not set"}</dd>
                  </div>
                  <div>
                    <dt>Phone number</dt>
                    <dd>{data.phone_number || "Not set"}</dd>
                  </div>
                  <div>
                    <dt>University</dt>
                    <dd>
                      {data.university
                        ? `${data.university.short_name} — ${data.university.name}${data.university.is_unlisted ? " (unlisted institution)" : ""}`
                        : "Not set"}
                    </dd>
                  </div>
                  <div>
                    <dt>Participation</dt>
                    <dd>{data.role === "GUEST" ? "Attendee" : "Competitor"}</dd>
                  </div>
                  <div>
                    <dt>Account status</dt>
                    <dd>{data.account_status === "ACTIVE" ? "Active" : "Pending verification"}</dd>
                  </div>
                </dl>
              </div>
            </section>

            <section className="ctf-card" aria-labelledby="settings-appearance-heading">
              <div className="ctf-card-head">
                <h2 id="settings-appearance-heading">Appearance</h2>
              </div>
              <div className="ctf-card-body">
                <p className="ctf-muted ctf-settings-lead">Choose how the competition site looks.</p>
                <div className="ctf-settings-options" role="radiogroup" aria-label="Theme">
                  {THEME_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={theme === option.value}
                      className={`ctf-choice ctf-settings-option${theme === option.value ? " selected" : ""}`}
                      onClick={() => setTheme(option.value)}
                    >
                      <span className="ctf-choice-top">
                        <span className="ctf-radio" aria-hidden="true" />
                        <strong>{option.label}</strong>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>

          <div className="ctf-dash-col">
            <section className="ctf-card" aria-labelledby="settings-privacy-heading">
              <div className="ctf-card-head">
                <h2 id="settings-privacy-heading">Privacy</h2>
              </div>
              <div className="ctf-card-body">
                {preferenceNotice && (
                  <div className="alert alert-success" role="status">
                    {preferenceNotice}
                  </div>
                )}
                {preferenceError && (
                  <div className="alert alert-error" role="alert">
                    {preferenceError}
                  </div>
                )}
                <label className="ctf-check-row ctf-check-row-plain">
                  <input
                    type="checkbox"
                    checked={data.public_listing_opt_out}
                    disabled={savingPreference}
                    onChange={(e) => void handlePreferenceChange(e.target.checked)}
                  />
                  <span>Hide me from public listings and public competition activity</span>
                </label>
                <p className="ctf-muted ctf-settings-note">
                  You keep your points and standing. Your username is removed from the public leaderboard and solve feed.
                </p>
              </div>
            </section>

            <section className="ctf-card" aria-labelledby="settings-security-heading">
              <div className="ctf-card-head">
                <h2 id="settings-security-heading">Password</h2>
              </div>
              <div className="ctf-card-body">
                <p className="ctf-muted ctf-settings-lead">Changing your password signs out your other sessions.</p>
                <form className="stack-form" onSubmit={handlePasswordChange} noValidate>
                  {passwordNotice && (
                    <div className="alert alert-success" role="status">
                      {passwordNotice}
                    </div>
                  )}
                  {passwordError && (
                    <div className="alert alert-error" role="alert">
                      {passwordError}
                    </div>
                  )}
                  <div className="field">
                    <label htmlFor="settings_current_password">Current password</label>
                    <input
                      id="settings_current_password"
                      type="password"
                      autoComplete="current-password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                    />
                    <FieldError messages={passwordErrors.current_password} />
                  </div>
                  <div className="field">
                    <label htmlFor="settings_new_password">New password</label>
                    <input
                      id="settings_new_password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <PasswordStrengthMeter password={newPassword} />
                    <FieldError messages={passwordErrors.new_password} />
                  </div>
                  <div className="field">
                    <label htmlFor="settings_confirm_password">Confirm new password</label>
                    <input
                      id="settings_confirm_password"
                      type="password"
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPasswordConfirm}
                      onChange={(e) => setNewPasswordConfirm(e.target.value)}
                    />
                    <FieldError messages={passwordErrors.new_password_confirm} />
                  </div>
                  <button className="button" type="submit" disabled={changingPassword}>
                    {changingPassword ? "Changing password…" : "Change password"}
                  </button>
                </form>
              </div>
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
