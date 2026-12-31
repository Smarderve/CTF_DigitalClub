import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import bellIcon from "@iconify-icons/lucide/bell";
import keyRoundIcon from "@iconify-icons/lucide/key-round";
import lockIcon from "@iconify-icons/lucide/lock";
import paletteIcon from "@iconify-icons/lucide/palette";
import saveIcon from "@iconify-icons/lucide/save";
import settingsIcon from "@iconify-icons/lucide/settings";
import userRoundIcon from "@iconify-icons/lucide/user-round";
import circleHelpIcon from "@iconify-icons/lucide/circle-help";
import { api, ApiError, fieldErrors } from "../api/client";
import type { Gender, ProfileData, University, UsernameAvailability } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import AppearancePanel from "../components/AppearancePanel";
import { FieldError } from "../components/Layout";
import ParticipantAvatar from "../components/ParticipantAvatar";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import PhoneInput from "../components/PhoneInput";
import { errorMessage, labelFor, notificationCategoryLabels } from "../format";
import { useOptionalNotifications } from "../notifications/NotificationContext";
import { validatePasswordClient } from "../passwordValidation";
import {
  DEFAULT_COUNTRY,
  normalizePhoneDigits,
  parsePhoneInput,
  toE164,
  validateNationalPhone,
  type PhoneCountry,
} from "../phone";
import { usePreferences } from "../theme";
import { TourHelpContent } from "../tour/GuidedTourHelp";

type Section = "general" | "appearance" | "account" | "notifications" | "privacy" | "security" | "help";

const SECTIONS: Array<{ id: Section; label: string; icon: ReactNode }> = [
  { id: "general", label: "General", icon: <Icon icon={settingsIcon as never} width={18} height={18} aria-hidden="true" /> },
  { id: "appearance", label: "Appearance", icon: <Icon icon={paletteIcon as never} width={18} height={18} aria-hidden="true" /> },
  { id: "account", label: "Account", icon: <Icon icon={userRoundIcon as never} width={18} height={18} aria-hidden="true" /> },
  { id: "notifications", label: "Notifications", icon: <Icon icon={bellIcon as never} width={18} height={18} aria-hidden="true" /> },
  { id: "privacy", label: "Privacy", icon: <Icon icon={lockIcon as never} width={18} height={18} aria-hidden="true" /> },
  { id: "security", label: "Security", icon: <Icon icon={keyRoundIcon as never} width={18} height={18} aria-hidden="true" /> },
  { id: "help", label: "Help", icon: <Icon icon={circleHelpIcon as never} width={18} height={18} aria-hidden="true" /> },
];

const APPROVED_UNIVERSITIES = ["kiut", "udsm", "dit", "cbe", "ifm", "uniqueacademy"];

function universityKey(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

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

function formatUniversityLabel(university: University) {
  if (universityKey(university.short_name) === universityKey(university.name)) return university.name;
  return `${university.short_name} — ${university.name}`;
}

export default function SettingsPage() {
  const { session, refreshSession, logout } = useAuth();
  const notificationState = useOptionalNotifications();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { reset: resetPreferences } = usePreferences();
  const requestedSection = params.get("section");
  const section: Section = SECTIONS.some((entry) => entry.id === requestedSection)
    ? (requestedSection as Section)
    : "general";

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [universities, setUniversities] = useState<University[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [gender, setGender] = useState<Gender>("RATHER_NOT_SAY");
  const [universityChoice, setUniversityChoice] = useState("");
  const [otherUniversity, setOtherUniversity] = useState("");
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
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [notificationNotice, setNotificationNotice] = useState<string | null>(null);
  const [savingNotificationKey, setSavingNotificationKey] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string[]>>({});
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

  const selectSection = (next: Section) => {
    const nextParams = new URLSearchParams(params);
    nextParams.set("section", next);
    setParams(nextParams, { replace: true });
  };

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

  const applyUniversitySelection = useCallback((data: ProfileData, list: University[]) => {
    const current = data.university;
    if (!current) {
      setUniversityChoice("");
      setOtherUniversity("");
      return;
    }
    const listed = list.find((item) => item.id === current.id);
    if (listed) {
      setUniversityChoice(String(current.id));
      setOtherUniversity("");
    } else {
      setUniversityChoice("other");
      setOtherUniversity(current.name);
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [data, response] = await Promise.all([api.getProfile(), api.getUniversities()]);
      const approved = response.results
        .filter((item) => {
          if (item.is_unlisted) return false;
          const key = universityKey(item.short_name);
          return APPROVED_UNIVERSITIES.includes(key) || APPROVED_UNIVERSITIES.includes(universityKey(item.name));
        })
        .sort((a, b) => {
          const aKey = universityKey(a.short_name);
          const bKey = universityKey(b.short_name);
          const aIndex = APPROVED_UNIVERSITIES.indexOf(aKey) >= 0 ? APPROVED_UNIVERSITIES.indexOf(aKey) : APPROVED_UNIVERSITIES.indexOf(universityKey(a.name));
          const bIndex = APPROVED_UNIVERSITIES.indexOf(bKey) >= 0 ? APPROVED_UNIVERSITIES.indexOf(bKey) : APPROVED_UNIVERSITIES.indexOf(universityKey(b.name));
          return aIndex - bIndex;
        });
      setUniversities(approved);
      applyProfile(data);
      applyUniversitySelection(data, approved);
    } catch (err) {
      setLoadError(errorMessage(err, "Your settings could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [applyProfile, applyUniversitySelection]);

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
    if (!universityChoice) {
      next.university = "Choose your university.";
    } else if (universityChoice === "other") {
      if (!otherUniversity.trim()) next.other_university = "Enter your institution name.";
      else if (otherUniversity.trim().length > 150) next.other_university = "Use 150 characters or fewer.";
    }
    setLocalErrors(next);
    if (Object.keys(next).length > 0) return;

    setSavingProfile(true);
    setFieldErrorMap({});
    try {
      const isOther = universityChoice === "other";
      const updated = await api.updateProfile({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        username: cleanedUsername,
        email: email.trim().toLowerCase(),
        phone_number: toE164(phoneCountry, phoneDigits),
        gender,
        university: isOther ? null : Number(universityChoice),
        other_university: isOther ? otherUniversity.trim() : "",
      });
      applyProfile(updated);
      applyUniversitySelection(updated, universities);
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
      setPhotoError(
        errors.profile_photo?.[0] ??
          (err instanceof ApiError ? err.message : "The photo could not be uploaded."),
      );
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
          ? "Your profile is hidden from public listings, search and standings."
          : "Your profile is visible to other participants.",
      );
      await refreshSession?.();
    } catch (err) {
      setPreferenceError(errorMessage(err, "Your preference could not be saved."));
    } finally {
      setSavingPreference(false);
    }
  }

  async function updateNotificationPreference(
    key: "sound_enabled" | "in_app_enabled" | "category",
    value: boolean | string,
  ) {
    if (!notificationState) return;
    setSavingNotificationKey(key === "category" ? `category:${String(value)}` : key);
    setNotificationError(null);
    setNotificationNotice(null);
    try {
      if (key === "category") {
        const category = String(value);
        const disabled = new Set(notificationState.settings.disabled_categories ?? []);
        if (disabled.has(category)) disabled.delete(category);
        else disabled.add(category);
        await notificationState.updateSettings({ disabled_categories: Array.from(disabled) });
        setNotificationNotice("Notification categories updated.");
      } else {
        await notificationState.updateSettings({ [key]: Boolean(value) });
        setNotificationNotice(key === "sound_enabled" ? "Notification sound preference saved." : "In-platform notification preference saved.");
      }
    } catch (err) {
      setNotificationError(errorMessage(err, "Notification preferences could not be saved."));
    } finally {
      setSavingNotificationKey(null);
    }
  }

  async function handleNotificationMarkAll() {
    if (!notificationState) return;
    setSavingNotificationKey("mark-all");
    setNotificationError(null);
    setNotificationNotice(null);
    try {
      await notificationState.markAllRead();
      setNotificationNotice("All notifications marked as read.");
    } catch (err) {
      setNotificationError(errorMessage(err, "Notifications could not be marked as read."));
    } finally {
      setSavingNotificationKey(null);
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

  async function handleSignOut() {
    await logout();
    navigate("/login", { replace: true });
  }

  const avatarPreview = useMemo(() => {
    if (!profile?.avatar_url) return null;
    if (!avatarVersion) return profile.avatar_url;
    return `${profile.avatar_url}${profile.avatar_url.includes("?") ? "&" : "?"}v=${avatarVersion}`;
  }, [profile?.avatar_url, avatarVersion]);

  const roleLabel =
    profile?.account_category === "GUEST"
      ? "Attendee"
      : profile?.account_category === "ADMINISTRATOR"
        ? "Administrator"
        : "Competitor";
  const timeZone =
    typeof Intl !== "undefined"
      ? Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ")
      : "UTC";
  const settingsTourTarget =
    session?.is_administrator || profile?.account_category === "ADMINISTRATOR"
      ? "admin-account-settings"
      : profile?.account_category === "GUEST"
        ? "guest-settings"
        : "competitor-settings";

  return (
    <AppShell>
      <header className="ctf-page-head" data-tour={settingsTourTarget}>
        <h1>
          <Icon icon={settingsIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
          Settings
        </h1>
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
          <nav className="ctf-settings-nav" aria-label="Settings sections">
            <ul>
              {SECTIONS.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={section === item.id ? "page" : undefined}
                    className={`ctf-settings-nav-item${section === item.id ? " active" : ""}`}
                    onClick={() => selectSection(item.id)}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="ctf-settings-content">
            {section === "general" && (
              <div id="settings-panel-general" className="ctf-settings-stack">
                <section className="ctf-card" aria-labelledby="settings-general-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-general-title">Language and region</h2>
                  </div>
                  <div className="ctf-card-body ctf-setting-rows">
                    <div className="ctf-setting-row">
                      <span>Language</span>
                      <strong>English</strong>
                    </div>
                    <div className="ctf-setting-row">
                      <span>Time zone</span>
                      <strong>{timeZone}</strong>
                    </div>
                  </div>
                </section>
                <section className="ctf-card" aria-labelledby="settings-device-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-device-title">Device preferences</h2>
                  </div>
                  <div className="ctf-card-body ctf-setting-row">
                    <div>
                      <strong>Preferences saved on this device</strong>
                      <small>Theme, accent, text size, motion and contrast.</small>
                    </div>
                    <button type="button" className="button button-secondary button-small" onClick={resetPreferences}>
                      Reset preferences
                    </button>
                  </div>
                </section>
              </div>
            )}

            {section === "appearance" && (
              <div id="settings-panel-appearance">
                <AppearancePanel />
              </div>
            )}

            {section === "account" && (
              <div id="settings-panel-account" className="ctf-settings-stack">
                <section className="ctf-card" aria-labelledby="settings-identity-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-identity-title">Profile</h2>
                  </div>
                  <div className="ctf-card-body">
                    <div className="ctf-settings-identity">
                      <ParticipantAvatar
                        name={profile.full_name || profile.username}
                        src={avatarPreview}
                        variant={profile.avatar_variant}
                        size="lg"
                        alt="Profile photo"
                      />
                      <div className="ctf-settings-identity-copy">
                        <strong>{profile.full_name || profile.username}</strong>
                        <span>@{profile.username}</span>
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
                        <small className="ctf-muted">JPEG, PNG or WebP. Maximum 2 MB.</small>
                        {photoError && <p className="field-error" role="alert">{photoError}</p>}
                      </div>
                      <dl className="ctf-settings-identity-meta">
                        <div>
                          <dt>Participation</dt>
                          <dd>{roleLabel}</dd>
                        </div>
                        <div>
                          <dt>Account status</dt>
                          <dd>{profile.account_status === "ACTIVE" ? "Active" : "Pending verification"}</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </section>

                <form className="ctf-settings-stack" onSubmit={saveProfile} noValidate>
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

                  <section className="ctf-card" aria-labelledby="settings-personal-title">
                    <div className="ctf-card-head">
                      <h2 id="settings-personal-title">Personal details</h2>
                    </div>
                    <div className="ctf-card-body ctf-settings-fields">
                      <div className="ctf-row two">
                        <div className="ctf-field">
                          <label htmlFor="settings_first_name">First name</label>
                          <input
                            id="settings_first_name"
                            autoComplete="given-name"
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
                            autoComplete="family-name"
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

                      <div className="ctf-row two">
                        <div className="ctf-field">
                          <label htmlFor="settings_username">Username</label>
                          <div className="username-check">
                            <span className="input-prefix" aria-hidden="true">@</span>
                            <input
                              id="settings_username"
                              autoComplete="username"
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
                            autoComplete="email"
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

                      <fieldset className="ctf-field ctf-fieldset">
                        <legend>Gender</legend>
                        <div className="ctf-radio-inline">
                          {GENDER_OPTIONS.map(([value, label]) => (
                            <label key={value} className="ctf-radio-row ctf-radio-row-inline">
                              <input
                                id={`settings_gender_${value.toLowerCase()}`}
                                type="radio"
                                name="settings_gender"
                                value={value}
                                checked={gender === value}
                                onChange={() => setGender(value)}
                              />
                              <span>{label}</span>
                            </label>
                          ))}
                        </div>
                        <FieldError messages={fieldErrorMap.gender} />
                      </fieldset>
                    </div>
                  </section>

                  <section className="ctf-card" aria-labelledby="settings-university-title">
                    <div className="ctf-card-head">
                      <h2 id="settings-university-title">University</h2>
                    </div>
                    <div className="ctf-card-body ctf-settings-fields">
                      <div className="ctf-field">
                        <label htmlFor="settings_university">College or university</label>
                        <select
                          id="settings_university"
                          value={universityChoice}
                          onChange={(event) => {
                            setUniversityChoice(event.target.value);
                            clearFieldError("university");
                            clearFieldError("other_university");
                          }}
                          aria-invalid={Boolean(localErrors.university || fieldErrorMap.university?.length)}
                        >
                          <option value="">Select your university</option>
                          {universities.map((university) => (
                            <option key={university.id} value={String(university.id)}>
                              {formatUniversityLabel(university)}
                            </option>
                          ))}
                          <option value="other">Other — enter your institution name</option>
                        </select>
                        <FieldError messages={localErrors.university ? [localErrors.university] : fieldErrorMap.university} />
                      </div>

                      {universityChoice === "other" && (
                        <div className="ctf-field">
                          <label htmlFor="settings_other_university">Institution name</label>
                          <input
                            id="settings_other_university"
                            value={otherUniversity}
                            maxLength={150}
                            placeholder="Enter your university or college"
                            onChange={(event) => {
                              setOtherUniversity(event.target.value);
                              clearFieldError("other_university");
                            }}
                            aria-invalid={Boolean(localErrors.other_university || fieldErrorMap.other_university?.length)}
                          />
                          <FieldError messages={localErrors.other_university ? [localErrors.other_university] : fieldErrorMap.other_university} />
                        </div>
                      )}
                    </div>
                  </section>

                  <div className="ctf-settings-form-actions">
                    <button className="button" type="submit" disabled={savingProfile || usernameChecking}>
                      <Icon icon={saveIcon as never} width={16} height={16} aria-hidden="true" />
                      {savingProfile ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {section === "notifications" && (
              <div id="settings-panel-notifications" className="ctf-settings-stack">
                <section className="ctf-card" aria-labelledby="settings-notifications-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-notifications-title">Notification preferences</h2>
                  </div>
                  <div className="ctf-card-body ctf-settings-stack">
                    {!notificationState ? (
                      <p className="ctf-muted">Notification preferences are unavailable right now.</p>
                    ) : (
                      <>
                        {notificationNotice && (
                          <div className="alert alert-success" role="status">{notificationNotice}</div>
                        )}
                        {notificationError && (
                          <div className="alert alert-error" role="alert">{notificationError}</div>
                        )}
                        <div className="ctf-setting-row">
                          <div>
                            <strong>Notification sound</strong>
                            <small>Play a short, subtle chime when a new notification arrives. Audio starts after your first interaction with the page.</small>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={notificationState.settings.sound_enabled}
                            aria-label="Notification sound"
                            className={`ctf-switch${notificationState.settings.sound_enabled ? " is-on" : ""}`}
                            disabled={savingNotificationKey === "sound_enabled"}
                            onClick={() => void updateNotificationPreference("sound_enabled", !notificationState.settings.sound_enabled)}
                          >
                            <span aria-hidden="true" />
                          </button>
                        </div>
                        <div className="ctf-setting-row">
                          <div>
                            <strong>In-platform notification popups</strong>
                            <small>Show temporary popups in the corner of the dashboard for new notifications.</small>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={notificationState.settings.in_app_enabled}
                            aria-label="In-platform notification popups"
                            className={`ctf-switch${notificationState.settings.in_app_enabled ? " is-on" : ""}`}
                            disabled={savingNotificationKey === "in_app_enabled"}
                            onClick={() => void updateNotificationPreference("in_app_enabled", !notificationState.settings.in_app_enabled)}
                          >
                            <span aria-hidden="true" />
                          </button>
                        </div>
                        <div className="ctf-notification-pref-block">
                          <strong>Notification categories</strong>
                          <p className="ctf-muted ctf-settings-note">
                            Essential account, security and competition notices cannot be disabled.
                          </p>
                          <div className="ctf-notification-pref-list">
                            {(notificationState.settings.essential_categories ?? []).map((value) => (
                              <div key={value} className="ctf-notification-pref-row is-locked">
                                <span>{labelFor(notificationCategoryLabels, value)}</span>
                                <span className="badge">Always on</span>
                              </div>
                            ))}
                            {(notificationState.settings.optional_categories ?? []).map((value) => {
                              const disabled = (notificationState.settings.disabled_categories ?? []).includes(value);
                              return (
                                <div key={value} className="ctf-notification-pref-row">
                                  <span>{labelFor(notificationCategoryLabels, value)}</span>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={!disabled}
                                    aria-label={`${labelFor(notificationCategoryLabels, value)} notifications`}
                                    className={`ctf-switch${!disabled ? " is-on" : ""}`}
                                    disabled={savingNotificationKey === `category:${value}`}
                                    onClick={() => void updateNotificationPreference("category", value)}
                                  >
                                    <span aria-hidden="true" />
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                        <div className="ctf-setting-row">
                          <div>
                            <strong>Unread notifications</strong>
                            <small>{notificationState.unreadCount} unread notification{notificationState.unreadCount === 1 ? "" : "s"} in your notification centre.</small>
                          </div>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={notificationState.unreadCount === 0 || savingNotificationKey === "mark-all"}
                            onClick={() => void handleNotificationMarkAll()}
                          >
                            Mark all as read
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </section>
              </div>
            )}

            {section === "privacy" && (
              <div id="settings-panel-privacy" className="ctf-settings-stack">
                <section className="ctf-card" aria-labelledby="settings-privacy-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-privacy-title">Profile visibility</h2>
                    <span className={`badge ${profile.public_listing_opt_out ? "badge-warning" : "badge-success"}`}>
                      {profile.public_listing_opt_out ? "Hidden" : "Public"}
                    </span>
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
                    <div className="ctf-setting-row">
                      <div>
                        <strong>Public profile</strong>
                        <small>Show your name, username, university and avatar in search and standings.</small>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!profile.public_listing_opt_out}
                        aria-label="Public profile"
                        className={`ctf-switch${!profile.public_listing_opt_out ? " is-on" : ""}`}
                        disabled={savingPreference}
                        onClick={() => void handlePreferenceChange(!profile.public_listing_opt_out)}
                      >
                        <span aria-hidden="true" />
                      </button>
                    </div>
                    <p className="ctf-muted ctf-settings-note">
                      Email, phone number, ticket credentials and registration details are never shown on your public profile.
                    </p>
                  </div>
                </section>
              </div>
            )}

            {section === "help" && (
              <div id="settings-panel-help" className="ctf-settings-stack">
                <section className="ctf-card" aria-labelledby="settings-help-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-help-title">Help &amp; walkthrough</h2>
                  </div>
                  <div className="ctf-card-body">
                    <TourHelpContent />
                  </div>
                </section>
              </div>
            )}

            {section === "security" && (
              <div id="settings-panel-security" className="ctf-settings-stack">
                <section className="ctf-card" aria-labelledby="settings-password-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-password-title">Password</h2>
                  </div>
                  <div className="ctf-card-body">
                    <form className="ctf-settings-fields" onSubmit={handlePasswordChange} noValidate>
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
                      <div className="ctf-field">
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
                      <div className="ctf-field">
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
                      <div className="ctf-field">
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
                      <div className="ctf-settings-form-actions">
                        <button className="button" type="submit" disabled={changingPassword}>
                          <Icon icon={keyRoundIcon as never} width={16} height={16} aria-hidden="true" />
                          {changingPassword ? "Changing password…" : "Change password"}
                        </button>
                      </div>
                    </form>
                  </div>
                </section>

                <section className="ctf-card" aria-labelledby="settings-session-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-session-title">Current session</h2>
                  </div>
                  <div className="ctf-card-body ctf-setting-rows">
                    <div className="ctf-setting-row">
                      <span>Signed in as</span>
                      <strong>{session?.user.email ?? profile.email}</strong>
                    </div>
                    <div className="ctf-setting-row">
                      <span>Role</span>
                      <strong>{roleLabel}</strong>
                    </div>
                    <div className="ctf-setting-row">
                      <span>Device</span>
                      <strong>This browser</strong>
                    </div>
                    <div className="ctf-settings-session-action">
                      <button type="button" className="button button-secondary button-small" onClick={() => void handleSignOut()}>
                        Log out
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </AppShell>
  );
}
