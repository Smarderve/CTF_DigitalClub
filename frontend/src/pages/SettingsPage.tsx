import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { api, ApiError, fieldErrors } from "../api/client";
import type { Gender, ProfileData, UsernameAvailability } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { FieldError } from "../components/Layout";
import ParticipantAvatar from "../components/ParticipantAvatar";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import PhoneInput from "../components/PhoneInput";
import { errorMessage } from "../format";
import { validatePasswordClient } from "../passwordValidation";
import {
  DEFAULT_COUNTRY,
  normalizePhoneDigits,
  parsePhoneInput,
  toE164,
  validateNationalPhone,
  type PhoneCountry,
} from "../phone";
import { useTheme, type Theme } from "../theme";

type Section = "profile" | "appearance" | "privacy" | "security";

const SECTIONS: Array<{ id: Section; label: string; description: string }> = [
  { id: "profile", label: "Profile", description: "Name, contact details and photo" },
  { id: "appearance", label: "Appearance", description: "Theme" },
  { id: "privacy", label: "Privacy", description: "Public listing" },
  { id: "security", label: "Security", description: "Password" },
];

const THEME_OPTIONS: Array<{ value: Theme; label: string }> = [
  { value: "clean", label: "Light" },
  { value: "night", label: "Dark" },
];

const GENDER_OPTIONS: Array<[Gender, string]> = [
  ["MALE", "Male"],
  ["FEMALE", "Female"],
  ["RATHER_NOT_SAY", "Rather not say"],
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function EyeIcon({ off = false }: { off?: boolean }) {
  return off ? (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A10.7 10.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 4" />
      <path d="M6.4 7.5A16.6 16.6 0 0 0 2.5 12s3.5 6 9.5 6a9.9 9.9 0 0 0 4-.8" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  ) : (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function SettingsPage() {
  const { refreshSession } = useAuth();
  const { theme, setTheme } = useTheme();
  const [section, setSection] = useState<Section>("profile");

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [gender, setGender] = useState<Gender>("RATHER_NOT_SAY");
  const [phoneCountry, setPhoneCountry] = useState<PhoneCountry>(DEFAULT_COUNTRY);
  const [phoneDigits, setPhoneDigits] = useState("");

  const [usernameState, setUsernameState] = useState<UsernameAvailability | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameRetry, setUsernameRetry] = useState(0);
  const usernameRequest = useRef(0);

  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});
  const [fieldErrorMap, setFieldErrorMap] = useState<Record<string, string[]>>({});
  const [profileNotice, setProfileNotice] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [avatarVersion, setAvatarVersion] = useState(0);

  const [savingPreference, setSavingPreference] = useState(false);
  const [preferenceNotice, setPreferenceNotice] = useState<string | null>(null);
  const [preferenceError, setPreferenceError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string[]>>({});
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  const applyProfile = useCallback((data: ProfileData) => {
    setProfile(data);
    setFirstName(data.first_name);
    setLastName(data.last_name);
    setUsername(data.username);
    setEmail(data.email);
    setGender(data.gender);
    const parsed = parsePhoneInput(DEFAULT_COUNTRY, data.phone_number || "");
    setPhoneCountry(parsed.country);
    setPhoneDigits(parsed.digits);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      applyProfile(await api.getProfile());
    } catch (err) {
      setLoadError(errorMessage(err, "Your settings could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [applyProfile]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const cleaned = username.trim().replace(/^@/, "").toLowerCase();
    setUsernameState(null);
    setUsernameError(null);
    setUsernameChecking(false);
    if (!profile || !cleaned || cleaned.length < 3) {
      usernameRequest.current += 1;
      return;
    }
    if (cleaned === profile.username) {
      usernameRequest.current += 1;
      setUsernameState({
        username: cleaned,
        available: true,
        message: "This is your current username.",
        suggestions: [],
      });
      return;
    }
    const requestId = ++usernameRequest.current;
    const timer = window.setTimeout(() => {
      setUsernameChecking(true);
      api
        .checkProfileUsername(cleaned)
        .then((result) => {
          if (requestId !== usernameRequest.current) return;
          setUsernameState(result);
          setUsernameChecking(false);
        })
        .catch(() => {
          if (requestId !== usernameRequest.current) return;
          setUsernameChecking(false);
          setUsernameError("Could not check username availability. Try again.");
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [username, usernameRetry, profile]);

  function clearFieldError(field: string) {
    setLocalErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setFieldErrorMap((current) => ({ ...current, [field]: [] }));
  }

  const usernameTaken = Boolean(
    usernameState &&
      !usernameState.available &&
      (usernameState.message.toLowerCase().includes("taken") ||
        usernameState.message.toLowerCase().includes("reserved")),
  );
  const usernameChanged = Boolean(profile && username.trim().replace(/^@/, "").toLowerCase() !== profile.username);

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setProfileNotice(null);
    setProfileError(null);
    const next: Record<string, string> = {};
    if (!firstName.trim()) next.first_name = "Enter your first name.";
    if (!lastName.trim()) next.last_name = "Enter your last name.";
    const cleanedUsername = username.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(cleanedUsername)) {
      next.username = "Use 3 to 30 letters, numbers or underscores.";
    } else if (usernameState && !usernameState.available) {
      next.username = usernameState.message || "Choose an available username.";
    }
    if (!EMAIL_RE.test(email.trim())) next.email = "Enter a valid email address.";
    const phoneProblem = validateNationalPhone(phoneCountry, phoneDigits);
    if (phoneProblem) next.phone_number = phoneProblem;
    setLocalErrors(next);
    if (Object.keys(next).length > 0) return;

    setSavingProfile(true);
    setFieldErrorMap({});
    try {
      const updated = await api.updateProfile({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        username: cleanedUsername,
        email: email.trim().toLowerCase(),
        phone_number: toE164(phoneCountry, phoneDigits),
        gender,
      });
      applyProfile(updated);
      setProfileNotice("Profile saved.");
      await refreshSession?.();
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrorMap(fieldErrors(err));
        setProfileError(err.message);
      } else {
        setProfileError("Your profile could not be saved. Try again.");
      }
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError(null);
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setPhotoError("Upload a JPEG, PNG or WebP image.");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setPhotoError("The image must be 2 MB or smaller.");
      return;
    }
    setPhotoBusy(true);
    try {
      const updated = await api.uploadProfilePhoto(file);
      setProfile(updated);
      setAvatarVersion(Date.now());
      setPhotoError(null);
      await refreshSession?.();
    } catch (err) {
      const errors = fieldErrors(err);
      setPhotoError(errors.profile_photo?.[0] ?? (err instanceof ApiError ? err.message : "The photo could not be uploaded."));
    } finally {
      setPhotoBusy(false);
    }
  }

  async function removePhoto() {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const updated = await api.removeProfilePhoto();
      setProfile(updated);
      setAvatarVersion(Date.now());
      await refreshSession?.();
    } catch (err) {
      setPhotoError(err instanceof ApiError ? err.message : "The photo could not be removed.");
    } finally {
      setPhotoBusy(false);
    }
  }

  async function handlePreferenceChange(optOut: boolean) {
    setSavingPreference(true);
    setPreferenceNotice(null);
    setPreferenceError(null);
    try {
      const result = await api.updatePreferences(optOut);
      setProfile((current) =>
        current ? { ...current, public_listing_opt_out: result.public_listing_opt_out } : current,
      );
      setPreferenceNotice(
        result.public_listing_opt_out
          ? "You are hidden from public listings, search and the public solve feed."
          : "You are listed publicly by username and university.",
      );
      await refreshSession?.();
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

  const avatarPreview = useMemo(() => {
    if (!profile?.avatar_url) return null;
    if (!avatarVersion) return profile.avatar_url;
    return `${profile.avatar_url}${profile.avatar_url.includes("?") ? "&" : "?"}v=${avatarVersion}`;
  }, [profile?.avatar_url, avatarVersion]);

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

      {!loading && loadError && !profile && (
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

      {profile && (
        <div className="ctf-settings-layout">
          <aside className="ctf-settings-nav" role="tablist" aria-label="Settings sections">
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`settings-tab-${item.id}`}
                aria-selected={section === item.id}
                aria-controls={`settings-panel-${item.id}`}
                className={`ctf-settings-nav-item${section === item.id ? " active" : ""}`}
                onClick={() => setSection(item.id)}
              >
                <strong>{item.label}</strong>
                <small>{item.description}</small>
              </button>
            ))}
          </aside>

          <div className="ctf-settings-content">
            {section === "profile" && (
              <section
                id="settings-panel-profile"
                role="tabpanel"
                aria-labelledby="settings-tab-profile"
                className="ctf-card"
              >
                <div className="ctf-card-head">
                  <h2>Profile</h2>
                </div>
                <div className="ctf-card-body">
                  <div className="ctf-settings-photo-row">
                    <ParticipantAvatar
                      name={profile.full_name || profile.username}
                      src={avatarPreview}
                      size="lg"
                      alt="Profile photo"
                    />
                    <div className="ctf-settings-photo-actions">
                      <div className="ctf-settings-photo-buttons">
                        <input
                          ref={fileInputRef}
                          id="profile_photo"
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="visually-hidden"
                          aria-label="Choose profile photo"
                          onChange={(event) => void handlePhotoChange(event)}
                        />
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={photoBusy}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          {photoBusy ? "Uploading…" : profile.avatar_url ? "Replace photo" : "Upload photo"}
                        </button>
                        {profile.avatar_url && (
                          <button
                            type="button"
                            className="button button-quiet button-small"
                            disabled={photoBusy}
                            onClick={() => void removePhoto()}
                          >
                            Remove photo
                          </button>
                        )}
                      </div>
                      <p className="ctf-muted ctf-settings-photo-note">JPEG, PNG or WebP. Maximum 2 MB.</p>
                      {photoError && <p className="field-error" role="alert">{photoError}</p>}
                    </div>
                  </div>

                  <dl className="ctf-details ctf-settings-readonly">
                    <div>
                      <dt>University</dt>
                      <dd>
                        {profile.university
                          ? `${profile.university.short_name} — ${profile.university.name}`
                          : "Not set"}
                      </dd>
                    </div>
                    <div>
                      <dt>Participation</dt>
                      <dd>{profile.account_category === "GUEST" ? "Attendee" : profile.account_category === "ADMINISTRATOR" ? "Administrator" : "Competitor"}</dd>
                    </div>
                    <div>
                      <dt>Account status</dt>
                      <dd>{profile.account_status === "ACTIVE" ? "Active" : "Pending verification"}</dd>
                    </div>
                  </dl>

                  <form className="ctf-settings-form" onSubmit={saveProfile} noValidate>
                    {profileNotice && (
                      <div className="alert alert-success" role="status">
                        {profileNotice}
                      </div>
                    )}
                    {profileError && (
                      <div className="alert alert-error" role="alert">
                        {profileError}
                      </div>
                    )}

                    <div className="ctf-row two">
                      <div className="ctf-field">
                        <label htmlFor="settings_first_name">First name</label>
                        <input
                          id="settings_first_name"
                          value={firstName}
                          maxLength={150}
                          onChange={(event) => {
                            setFirstName(event.target.value);
                            clearFieldError("first_name");
                          }}
                          aria-invalid={Boolean(localErrors.first_name || fieldErrorMap.first_name?.length)}
                        />
                        <FieldError messages={localErrors.first_name ? [localErrors.first_name] : fieldErrorMap.first_name} />
                      </div>
                      <div className="ctf-field">
                        <label htmlFor="settings_last_name">Last name</label>
                        <input
                          id="settings_last_name"
                          value={lastName}
                          maxLength={150}
                          onChange={(event) => {
                            setLastName(event.target.value);
                            clearFieldError("last_name");
                          }}
                          aria-invalid={Boolean(localErrors.last_name || fieldErrorMap.last_name?.length)}
                        />
                        <FieldError messages={localErrors.last_name ? [localErrors.last_name] : fieldErrorMap.last_name} />
                      </div>
                    </div>

                    <div className="ctf-field">
                      <label htmlFor="settings_username">Username</label>
                      <div className="username-check">
                        <span className="input-prefix" aria-hidden="true">@</span>
                        <input
                          id="settings_username"
                          value={username}
                          maxLength={30}
                          autoCapitalize="none"
                          spellCheck={false}
                          onChange={(event) => {
                            setUsername(event.target.value);
                            clearFieldError("username");
                          }}
                          aria-invalid={Boolean(localErrors.username || fieldErrorMap.username?.length || usernameTaken)}
                        />
                      </div>
                      <div className="ctf-username-status" aria-live="polite">
                        {usernameChecking && <p className="ctf-username-checking">Checking…</p>}
                        {!usernameChecking && usernameError && (
                          <p className="field-error">
                            {usernameError}{" "}
                            <button type="button" className="link-button ctf-inline-link" onClick={() => setUsernameRetry((value) => value + 1)}>
                              Try again
                            </button>
                          </p>
                        )}
                        {!usernameChecking && !usernameError && usernameState && usernameChanged && (
                          usernameState.available ? (
                            <p className="field-success">Available</p>
                          ) : (
                            <>
                              <p className="field-error">{usernameState.message}</p>
                              {usernameState.suggestions.length > 0 && (
                                <div className="ctf-suggestions">
                                  <span className="ctf-suggestions-label">Suggestions</span>
                                  <div className="suggestion-row" aria-label="Suggested usernames">
                                    {usernameState.suggestions.map((suggestion) => (
                                      <button
                                        key={suggestion}
                                        type="button"
                                        className="suggestion-chip"
                                        onClick={() => {
                                          setUsername(suggestion);
                                          clearFieldError("username");
                                        }}
                                      >
                                        {suggestion}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </>
                          )
                        )}
                      </div>
                      <FieldError messages={localErrors.username ? [localErrors.username] : fieldErrorMap.username} />
                    </div>

                    <div className="ctf-field">
                      <label htmlFor="settings_email">Email address</label>
                      <input
                        id="settings_email"
                        type="email"
                        value={email}
                        maxLength={254}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          clearFieldError("email");
                        }}
                        aria-invalid={Boolean(localErrors.email || fieldErrorMap.email?.length)}
                      />
                      <FieldError messages={localErrors.email ? [localErrors.email] : fieldErrorMap.email} />
                    </div>

                    <div className="ctf-field">
                      <label htmlFor="settings_phone_number">Phone number</label>
                      <PhoneInput
                        id="settings_phone_number"
                        country={phoneCountry}
                        digits={phoneDigits}
                        onCountryChange={(next) => {
                          setPhoneCountry(next);
                          setPhoneDigits((value) => normalizePhoneDigits(value, next));
                          clearFieldError("phone_number");
                        }}
                        onDigitsChange={(value) => {
                          setPhoneDigits(value);
                          clearFieldError("phone_number");
                        }}
                        invalid={Boolean(localErrors.phone_number || fieldErrorMap.phone_number?.length)}
                      />
                      <FieldError messages={localErrors.phone_number ? [localErrors.phone_number] : fieldErrorMap.phone_number} />
                    </div>

                    <div className="ctf-field">
                      <span className="ctf-field-label" id="settings_gender_label">Gender</span>
                      <div className="ctf-choices ctf-choices-three" role="radiogroup" aria-labelledby="settings_gender_label">
                        {GENDER_OPTIONS.map(([value, label]) => (
                          <button
                            key={value}
                            id={`settings_gender_${value.toLowerCase()}`}
                            type="button"
                            role="radio"
                            aria-checked={gender === value}
                            className={`ctf-choice ctf-gender-choice${gender === value ? " selected" : ""}`}
                            onClick={() => setGender(value)}
                          >
                            <span className="ctf-choice-top">
                              <span className="ctf-radio" aria-hidden="true" />
                              <strong>{label}</strong>
                            </span>
                          </button>
                        ))}
                      </div>
                      <FieldError messages={fieldErrorMap.gender} />
                    </div>

                    <div className="ctf-settings-form-actions">
                      <button className="button" type="submit" disabled={savingProfile || usernameChecking}>
                        {savingProfile ? "Saving…" : "Save profile"}
                      </button>
                    </div>
                  </form>
                </div>
              </section>
            )}

            {section === "appearance" && (
              <section
                id="settings-panel-appearance"
                role="tabpanel"
                aria-labelledby="settings-tab-appearance"
                className="ctf-card"
              >
                <div className="ctf-card-head">
                  <h2>Appearance</h2>
                </div>
                <div className="ctf-card-body">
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
            )}

            {section === "privacy" && (
              <section
                id="settings-panel-privacy"
                role="tabpanel"
                aria-labelledby="settings-tab-privacy"
                className="ctf-card"
              >
                <div className="ctf-card-head">
                  <h2>Privacy</h2>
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
                      checked={profile.public_listing_opt_out}
                      disabled={savingPreference}
                      onChange={(event) => void handlePreferenceChange(event.target.checked)}
                    />
                    <span>Hide me from public listings, search and public competition activity</span>
                  </label>
                  <p className="ctf-muted ctf-settings-note">
                    You keep your points and standing. Your profile, avatar and username are hidden from other participants.
                  </p>
                </div>
              </section>
            )}

            {section === "security" && (
              <section
                id="settings-panel-security"
                role="tabpanel"
                aria-labelledby="settings-tab-security"
                className="ctf-card"
              >
                <div className="ctf-card-head">
                  <h2>Security</h2>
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
                        onChange={(event) => setCurrentPassword(event.target.value)}
                      />
                      <FieldError messages={passwordErrors.current_password} />
                    </div>
                    <div className="field">
                      <label htmlFor="settings_new_password">New password</label>
                      <div className="ctf-password">
                        <input
                          id="settings_new_password"
                          type={showNewPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={newPassword}
                          onChange={(event) => setNewPassword(event.target.value)}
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
                      <FieldError messages={passwordErrors.new_password} />
                    </div>
                    <div className="field">
                      <label htmlFor="settings_confirm_password">Confirm new password</label>
                      <div className="ctf-password">
                        <input
                          id="settings_confirm_password"
                          type={showConfirmPassword ? "text" : "password"}
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={newPasswordConfirm}
                          onChange={(event) => setNewPasswordConfirm(event.target.value)}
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
                      <FieldError messages={passwordErrors.new_password_confirm} />
                    </div>
                    <button className="button" type="submit" disabled={changingPassword}>
                      {changingPassword ? "Changing password…" : "Change password"}
                    </button>
                  </form>
                </div>
              </section>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
