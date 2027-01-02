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
import trash2Icon from "@iconify-icons/lucide/trash-2";
import { api, ApiError, fieldErrors } from "../api/client";
import type { Gender, ProfileData, University, UsernameAvailability } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import AppearancePanel from "../components/AppearancePanel";
import Dialog from "../components/Dialog";
import { FieldError } from "../components/Layout";
import ParticipantAvatar from "../components/ParticipantAvatar";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import PhoneInput from "../components/PhoneInput";
import { errorMessage, labelFor, notificationCategoryLabels } from "../format";
import { useOptionalNotifications } from "../notifications/NotificationContext";
import {
  NOTIFICATION_TONES,
  playNotificationSound,
  unlockNotificationAudio,
  type NotificationTone,
} from "../notifications/notificationSound";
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
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [notificationNotice, setNotificationNotice] = useState<string | null>(null);
  const [savingNotificationKey, setSavingNotificationKey] = useState<string | null>(null);
  const [selectedTone, setSelectedTone] = useState<NotificationTone>("CHIME");

  useEffect(() => {
    const current = notificationState?.settings.sound_tone;
    if (current && NOTIFICATION_TONES.some((tone) => tone.value === current)) {
      setSelectedTone(current as NotificationTone);
    }
  }, [notificationState?.settings.sound_tone]);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string[]>>({});
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [verificationBusy, setVerificationBusy] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState<string | null>(null);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [recoveryPassword, setRecoveryPassword] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [deactivatePassword, setDeactivatePassword] = useState("");
  const [deactivateConfirm, setDeactivateConfirm] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  const [deactivateError, setDeactivateError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await api.getProfile();
      applyProfile(data);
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
  const emailChanging = Boolean(profile && email.trim().toLowerCase() !== profile.email.toLowerCase());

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
    else if (emailChanging && !emailCurrentPassword) {
      next.email = "Enter your current password to change your email address.";
    }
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
        ...(emailChanging ? { current_password: emailCurrentPassword } : {}),
      });
      applyProfile(updated);
      setEmailCurrentPassword("");
      setProfileNotice(
        updated.pending_email
          ? "Profile saved. Check the new email address to verify it. Your current email stays active until then."
          : "Profile saved.",
      );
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

  async function saveNotificationTone(tone: NotificationTone) {
    if (!notificationState) return;
    setSavingNotificationKey("sound_tone");
    setNotificationError(null);
    setNotificationNotice(null);
    try {
      await notificationState.updateSettings({ sound_tone: tone });
      setSelectedTone(tone);
      setNotificationNotice("Notification tone saved.");
    } catch (err) {
      setNotificationError(errorMessage(err, "Notification tone could not be saved."));
    } finally {
      setSavingNotificationKey(null);
    }
  }

  function previewNotificationTone(tone: NotificationTone) {
    unlockNotificationAudio();
    window.setTimeout(() => playNotificationSound(tone), 0);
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
    if (changingPassword) return;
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
      setShowCurrentPassword(false);
      setShowNewPassword(false);
      setShowConfirmPassword(false);
      setPasswordErrors({});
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

  async function handleResendVerification() {
    if (verificationBusy) return;
    setVerificationBusy(true);
    setVerificationNotice(null);
    setVerificationError(null);
    try {
      const result = await api.requestEmailVerification();
      setVerificationNotice(
        result.message || "If your email is not verified, a new verification link has been sent.",
      );
    } catch (err) {
      if (err instanceof ApiError && err.code === "RATE_LIMITED") {
        setVerificationError("Too many requests. Wait a few minutes before trying again.");
      } else {
        setVerificationError(
          err instanceof ApiError ? err.message : "The verification email could not be sent. Try again.",
        );
      }
    } finally {
      setVerificationBusy(false);
    }
  }

  async function handleRegenerateRecoveryCodes(event: FormEvent) {
    event.preventDefault();
    if (recoveryBusy) return;
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryNotice(null);
    setRecoveryCodes([]);
    if (!recoveryPassword) {
      setRecoveryError("Enter your current password.");
      setRecoveryBusy(false);
      return;
    }
    try {
      const result = await api.regenerateMfaRecoveryCodes(recoveryPassword);
      setRecoveryPassword("");
      setRecoveryCodes(result.recovery_codes ?? []);
      setRecoveryNotice("New recovery codes were created. Old codes no longer work. Save these codes now; they are shown once.");
    } catch (err) {
      setRecoveryError(
        err instanceof ApiError ? err.message : "Recovery codes could not be regenerated. Try again.",
      );
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleDeleteAccount(event: FormEvent) {
    event.preventDefault();
    if (deleting) return;
    setDeleteError(null);
    if (!deletePassword) {
      setDeleteError("Enter your current password.");
      return;
    }
    if (!deleteConfirm) {
      setDeleteError("Confirm that you want to permanently delete your account.");
      return;
    }
    setDeleting(true);
    try {
      await api.deleteAccount(deletePassword, true);
      setDeletePassword("");
      setDeleteConfirm(false);
      setDeleteOpen(false);
      await logout();
      navigate("/login", {
        replace: true,
        state: {
          notice: "Your account was permanently deleted and all sessions were signed out.",
        },
      });
    } catch (err) {
      const errors = fieldErrors(err);
      setDeletePassword("");
      setDeleteError(
        errors.current_password?.[0] ??
          errors.confirm?.[0] ??
          (err instanceof ApiError ? err.message : "Your account could not be deleted. Try again."),
      );
    } finally {
      setDeleting(false);
    }
  }

  function closeDeleteDialog() {
    if (deleting) return;
    setDeleteOpen(false);
    setDeletePassword("");
    setDeleteConfirm(false);
    setDeleteError(null);
  }

  async function handleDeactivate(event: FormEvent) {
    event.preventDefault();
    if (deactivating) return;
    setDeactivateError(null);
    if (!deactivatePassword) {
      setDeactivateError("Enter your current password.");
      return;
    }
    if (!deactivateConfirm) {
      setDeactivateError("Confirm that you want to deactivate your account.");
      return;
    }
    setDeactivating(true);
    try {
      await api.deactivateAccount(deactivatePassword, true);
      setDeactivatePassword("");
      setDeactivateConfirm(false);
      await logout();
      navigate("/login", {
        replace: true,
        state: { notice: "Your account was deactivated and all sessions were signed out." },
      });
    } catch (err) {
      setDeactivatePassword("");
      setDeactivateError(
        err instanceof ApiError ? err.message : "Your account could not be deactivated. Try again.",
      );
    } finally {
      setDeactivating(false);
    }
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
  const isAdministrator = Boolean(session?.is_administrator || profile?.account_category === "ADMINISTRATOR");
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
                          {profile?.pending_email && (
                            <p className="field-success" role="status">
                              Pending verification: {profile.pending_email}. Your current email stays active until the new address is verified.
                            </p>
                          )}
                          {emailChanging && (
                            <div className="ctf-field">
                              <label htmlFor="settings_email_current_password">Current password (to change email)</label>
                              <input
                                id="settings_email_current_password"
                                type="password"
                                autoComplete="current-password"
                                required
                                maxLength={1024}
                                value={emailCurrentPassword}
                                onChange={(event) => {
                                  setEmailCurrentPassword(event.target.value);
                                  clearFieldError("email");
                                }}
                                aria-invalid={Boolean(localErrors.email || fieldErrorMap.current_password?.length)}
                              />
                              <FieldError messages={fieldErrorMap.current_password} />
                            </div>
                          )}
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
                      <span className="badge">Locked after registration</span>
                    </div>
                    <div className="ctf-card-body ctf-settings-fields">
                      <div className="ctf-field">
                        <label htmlFor="settings_university">College or university</label>
                        <input
                          id="settings_university"
                          className="ctf-readonly-field"
                          value={
                            profile.university
                              ? formatUniversityLabel(profile.university)
                              : "No university recorded"
                          }
                          readOnly
                          aria-readonly="true"
                          aria-describedby="settings_university_note"
                        />
                        <p id="settings_university_note" className="ctf-muted ctf-settings-note">
                          Your university is permanently fixed to your account after registration. It cannot be changed here or through the API. If you registered under the wrong university, delete your account and register again with the correct one.
                        </p>
                      </div>
                    </div>
                  </section>

                  <div className="ctf-settings-form-actions">
                    <button className="button" type="submit" disabled={savingProfile || usernameChecking}>
                      <Icon icon={saveIcon as never} width={16} height={16} aria-hidden="true" />
                      {savingProfile ? "Saving…" : "Save changes"}
                    </button>
                  </div>
                </form>

                {!isAdministrator && (
                  <section className="ctf-card ctf-danger-zone" aria-labelledby="settings-danger-title">
                    <div className="ctf-card-head">
                      <h2 id="settings-danger-title">Danger zone</h2>
                      <span className="badge ctf-danger-badge">Permanent</span>
                    </div>
                    <div className="ctf-card-body ctf-danger-zone-body">
                      <div className="ctf-danger-zone-copy">
                        <strong>Delete account</strong>
                        <p>
                          Permanently close your account and remove your personal profile information. This is the only self-service option if you registered under the wrong university. Competition records, scores and audit history are kept according to retention rules.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="button button-danger"
                        onClick={() => {
                          setDeleteError(null);
                          setDeletePassword("");
                          setDeleteConfirm(false);
                          setDeleteOpen(true);
                        }}
                      >
                        <Icon icon={trash2Icon as never} width={16} height={16} aria-hidden="true" />
                        Delete account
                      </button>
                    </div>
                  </section>
                )}

                <Dialog
                  open={deleteOpen}
                  title="Delete your account permanently?"
                  description="This action cannot be undone. Review the consequences and confirm with your current password."
                  onClose={closeDeleteDialog}
                >
                  <form className="ctf-settings-fields" onSubmit={handleDeleteAccount} noValidate>
                    {deleteError && (
                      <div className="alert alert-error" role="alert">
                        {deleteError}
                      </div>
                    )}
                    <div className="ctf-delete-consequences">
                      <strong>What happens when you delete your account:</strong>
                      <ul>
                        <li>You are signed out on every device and cannot log in again.</li>
                        <li>Your name, username, email, phone number, photo and profile details are removed from the account.</li>
                        <li>Your university cannot be changed or recovered on this account. You can register a new account with the correct university using your email address.</li>
                        <li>Competition submissions, scores, certificates, registrations and audit history are preserved for integrity and retention requirements.</li>
                      </ul>
                    </div>
                    <div className="ctf-field">
                      <label htmlFor="settings_delete_password">Current password</label>
                      <input
                        id="settings_delete_password"
                        type="password"
                        autoComplete="current-password"
                        required
                        maxLength={1024}
                        value={deletePassword}
                        onChange={(event) => setDeletePassword(event.target.value)}
                        disabled={deleting}
                      />
                    </div>
                    <label className="ctf-radio-row ctf-delete-confirm" htmlFor="settings_delete_confirm">
                      <input
                        id="settings_delete_confirm"
                        type="checkbox"
                        checked={deleteConfirm}
                        onChange={(event) => setDeleteConfirm(event.target.checked)}
                        disabled={deleting}
                      />
                      <span>I understand that deleting my account is permanent and cannot be undone.</span>
                    </label>
                    <div className="dialog-actions">
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={closeDeleteDialog}
                        disabled={deleting}
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="button button-danger"
                        disabled={deleting || !deletePassword || !deleteConfirm}
                      >
                        {deleting ? "Deleting…" : "Permanently delete account"}
                      </button>
                    </div>
                  </form>
                </Dialog>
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
                        <div className="ctf-notif-tone-block">
                          <div>
                            <strong>Notification tone</strong>
                            <small>Choose the chime for new notification sounds. Audio starts after your first interaction with the page.</small>
                          </div>
                          <div className="ctf-tone-options" role="radiogroup" aria-label="Notification tone">
                            {(notificationState.settings.available_sound_tones?.length ? notificationState.settings.available_sound_tones : NOTIFICATION_TONES).map((tone) => {
                              const value = tone.value as NotificationTone;
                              const isSelected = selectedTone === value;
                              return (
                                <div key={value} className={`ctf-tone-option${isSelected ? " is-selected" : ""}`}>
                                  <label>
                                    <input
                                      type="radio"
                                      name="notification-tone"
                                      value={value}
                                      checked={isSelected}
                                      onChange={() => setSelectedTone(value)}
                                    />
                                    <span>{tone.label}</span>
                                  </label>
                                  <button
                                    type="button"
                                    className="button button-secondary button-small"
                                    aria-label={`Preview ${tone.label}`}
                                    disabled={!notificationState.settings.sound_enabled}
                                    onClick={() => previewNotificationTone(value)}
                                  >
                                    Preview
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                          {!notificationState.settings.sound_enabled && (
                            <p className="ctf-muted ctf-settings-note">Enable notification sounds to preview tones.</p>
                          )}
                          <div className="ctf-tone-actions">
                            <button
                              type="button"
                              className="button button-small"
                              disabled={savingNotificationKey === "sound_tone" || selectedTone === (notificationState.settings.sound_tone ?? "CHIME")}
                              onClick={() => void saveNotificationTone(selectedTone)}
                            >
                              {savingNotificationKey === "sound_tone" ? "Saving…" : "Save tone"}
                            </button>
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={savingNotificationKey === "sound_tone"}
                              onClick={() => void saveNotificationTone((notificationState.settings.default_sound_tone as NotificationTone) || "CHIME")}
                            >
                              Restore default tone
                            </button>
                          </div>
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
                        <div className="ctf-password">
                          <input
                            id="settings_current_password"
                            type={showCurrentPassword ? "text" : "password"}
                            autoComplete="current-password"
                            required
                            maxLength={1024}
                            value={currentPassword}
                            onChange={(event) => setCurrentPassword(event.target.value)}
                          />
                          <button
                            type="button"
                            className="ctf-password-toggle"
                            onClick={() => setShowCurrentPassword((value) => !value)}
                            aria-label={showCurrentPassword ? "Hide current password" : "Show current password"}
                            aria-pressed={showCurrentPassword}
                          >
                            <EyeIcon off={showCurrentPassword} />
                          </button>
                        </div>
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
                            minLength={15}
                            maxLength={1024}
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
                            minLength={15}
                            maxLength={1024}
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

                <section className="ctf-card" aria-labelledby="settings-email-verify-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-email-verify-title">Email verification</h2>
                  </div>
                  <div className="ctf-card-body ctf-settings-fields">
                    {verificationNotice && (
                      <div className="alert alert-success" role="status">
                        {verificationNotice}
                      </div>
                    )}
                    {verificationError && (
                      <div className="alert alert-error" role="alert">
                        {verificationError}
                      </div>
                    )}
                    {profile?.email_verified ? (
                      <p className="muted">Your email address {profile.email} is verified.</p>
                    ) : (
                      <>
                        <p className="muted">
                          Verify {profile?.email ?? "your email address"} so we can confirm you control it and send security notices.
                        </p>
                        <div className="ctf-settings-form-actions">
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={verificationBusy}
                            onClick={() => void handleResendVerification()}
                          >
                            {verificationBusy ? "Sending…" : "Resend verification email"}
                          </button>
                        </div>
                      </>
                    )}
                    {profile?.pending_email && (
                      <p className="field-success" role="status">
                        Pending email change: {profile.pending_email}. Verify the new address to finish the change.
                      </p>
                    )}
                  </div>
                </section>

                {session?.is_administrator && (
                  <section className="ctf-card" aria-labelledby="settings-mfa-recovery-title">
                    <div className="ctf-card-head">
                      <h2 id="settings-mfa-recovery-title">Administrator recovery codes</h2>
                    </div>
                    <div className="ctf-card-body ctf-settings-fields">
                      <p className="muted">
                        Generate new single-use recovery codes for your administrator account. Previous codes stop working immediately.
                      </p>
                      {recoveryNotice && (
                        <div className="alert alert-success" role="status">
                          {recoveryNotice}
                        </div>
                      )}
                      {recoveryError && (
                        <div className="alert alert-error" role="alert">
                          {recoveryError}
                        </div>
                      )}
                      {recoveryCodes.length > 0 && (
                        <ul className="code-list" aria-label="New MFA recovery codes">
                          {recoveryCodes.map((item) => (
                            <li key={item}>
                              <code>{item}</code>
                            </li>
                          ))}
                        </ul>
                      )}
                      <form className="ctf-settings-fields" onSubmit={handleRegenerateRecoveryCodes} noValidate>
                        <div className="ctf-field">
                          <label htmlFor="settings_recovery_password">Current password</label>
                          <input
                            id="settings_recovery_password"
                            type="password"
                            autoComplete="current-password"
                            required
                            maxLength={1024}
                            value={recoveryPassword}
                            onChange={(event) => setRecoveryPassword(event.target.value)}
                          />
                        </div>
                        <div className="ctf-settings-form-actions">
                          <button className="button button-secondary button-small" type="submit" disabled={recoveryBusy}>
                            {recoveryBusy ? "Generating…" : "Generate new recovery codes"}
                          </button>
                        </div>
                      </form>
                    </div>
                  </section>
                )}

                <section className="ctf-card" aria-labelledby="settings-deactivate-title">
                  <div className="ctf-card-head">
                    <h2 id="settings-deactivate-title">Deactivate account</h2>
                  </div>
                  <div className="ctf-card-body ctf-settings-fields">
                    <p className="muted">
                      Deactivating signs you out on every device and prevents login. Competition records and scores are kept according to retention rules. Contact the organisers if you need recovery.
                    </p>
                    {deactivateError && (
                      <div className="alert alert-error" role="alert">
                        {deactivateError}
                      </div>
                    )}
                    <form className="ctf-settings-fields" onSubmit={handleDeactivate} noValidate>
                      <div className="ctf-field">
                        <label htmlFor="settings_deactivate_password">Current password</label>
                        <input
                          id="settings_deactivate_password"
                          type="password"
                          autoComplete="current-password"
                          required
                          maxLength={1024}
                          value={deactivatePassword}
                          onChange={(event) => setDeactivatePassword(event.target.value)}
                        />
                      </div>
                      <label className="ctf-radio-row" htmlFor="settings_deactivate_confirm">
                        <input
                          id="settings_deactivate_confirm"
                          type="checkbox"
                          checked={deactivateConfirm}
                          onChange={(event) => setDeactivateConfirm(event.target.checked)}
                        />
                        <span>I understand that I cannot login again until the organisers restore my account.</span>
                      </label>
                      <div className="ctf-settings-form-actions">
                        <button className="button button-secondary button-small" type="submit" disabled={deactivating}>
                          {deactivating ? "Deactivating…" : "Deactivate my account"}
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
