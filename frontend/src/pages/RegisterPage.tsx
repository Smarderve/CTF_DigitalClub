import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import type { EventRegistrationOptions, UsernameAvailability } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { FieldError } from "../components/Layout";
import PasswordStrengthMeter from "../components/PasswordStrengthMeter";
import PhoneInput from "../components/PhoneInput";
import { validatePasswordClient } from "../passwordValidation";
import {
  DEFAULT_COUNTRY,
  normalizePhoneDigits,
  toE164,
  validateNationalPhone,
  type PhoneCountry,
} from "../phone";

type Audience = "COMPETITOR" | "GUEST";
type Gender = "MALE" | "FEMALE" | "RATHER_NOT_SAY";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const FIELD_IDS: Record<string, string> = {
  first_name: "first_name",
  last_name: "last_name",
  username: "username",
  email: "register_email",
  phone_number: "phone_number",
  gender: "gender_female",
  password: "password",
  password_confirm: "password_confirm",
  university: "university",
  other_university: "other_university",
  audience: "audience_competitor",
  consent: "consent",
};

function EyeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3l18 18" />
      <path d="M10.6 6.1A10.7 10.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3.2 4" />
      <path d="M6.4 7.5A16.6 16.6 0 0 0 2.5 12s3.5 6 9.5 6a9.9 9.9 0 0 0 4-.8" />
      <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </svg>
  );
}

function remainingLabel(remaining: number | null, unlimited: boolean) {
  if (unlimited || remaining === null) return "Unlimited places";
  if (remaining === 0) return "No places remaining";
  return `${remaining} ${remaining === 1 ? "place" : "places"} remaining`;
}

function focusFirstError(fields: Record<string, string>) {
  const first = Object.keys(fields).find((key) => FIELD_IDS[key]);
  if (!first) return;
  const element = document.getElementById(FIELD_IDS[first]);
  if (element instanceof HTMLElement) {
    element.focus({ preventScroll: false });
  }
}

function RegisterForm() {
  const navigate = useNavigate();
  const { signInWithSession } = useAuth();

  const [options, setOptions] = useState<EventRegistrationOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneCountry, setPhoneCountry] = useState<PhoneCountry>(DEFAULT_COUNTRY);
  const [phoneDigits, setPhoneDigits] = useState("");
  const [gender, setGender] = useState<Gender>("RATHER_NOT_SAY");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [universityChoice, setUniversityChoice] = useState("");
  const [otherUniversity, setOtherUniversity] = useState("");
  const [audience, setAudience] = useState<Audience | null>(null);
  const [consent, setConsent] = useState(false);

  const [usernameState, setUsernameState] = useState<UsernameAvailability | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const [usernameRetry, setUsernameRetry] = useState(0);
  const usernameRequest = useRef(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const loadOptions = useCallback(async () => {
    setOptionsLoading(true);
    setOptionsError(null);
    try {
      const data = await api.getRegistrationOptions();
      setOptions(data);
    } catch (err) {
      setOptions(null);
      setOptionsError(err instanceof ApiError ? err.message : "Registration details could not be loaded. Try again.");
    } finally {
      setOptionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOptions();
  }, [loadOptions]);

  useEffect(() => {
    const cleaned = username.trim().replace(/^@/, "").toLowerCase();
    setUsernameState(null);
    setUsernameError(null);
    setUsernameChecking(false);
    if (!cleaned || cleaned.length < 3) {
      usernameRequest.current += 1;
      return;
    }
    const requestId = ++usernameRequest.current;
    const timer = window.setTimeout(() => {
      setUsernameChecking(true);
      api
        .checkUsername(cleaned)
        .then((result) => {
          if (requestId !== usernameRequest.current) return;
          setUsernameState(result);
          setUsernameChecking(false);
        })
        .catch(() => {
          if (requestId !== usernameRequest.current) return;
          setUsernameChecking(false);
          setUsernameError("Could not check username availability. Check your connection and try again.");
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [username, usernameRetry]);

  const selectedCollege = useMemo(() => {
    if (!options || universityChoice === "" || universityChoice === "other") return null;
    return (options.universities ?? []).find((item) => String(item.university.id) === universityChoice) ?? null;
  }, [options, universityChoice]);

  const universityOptions = options?.universities ?? [];
  const otherSelected = universityChoice === "other";
  const registrationOpen = Boolean(options?.event?.registration_open);

  function clearFieldError(field: string) {
    setLocalErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
    setErrors((current) => ({ ...current, [field]: [] }));
  }

  function validateForm(): Record<string, string> {
    const next: Record<string, string> = {};

    if (!firstName.trim()) next.first_name = "Enter your first name.";
    if (!lastName.trim()) next.last_name = "Enter your last name.";

    const cleaned = username.trim().replace(/^@/, "").toLowerCase();
    if (!cleaned) next.username = "Enter a username.";
    else if (!/^[a-z0-9_]{3,30}$/.test(cleaned)) next.username = "Use 3 to 30 letters, numbers or underscores.";

    if (!EMAIL_RE.test(email.trim())) next.email = "Enter a valid email address.";
    const phoneProblem = validateNationalPhone(phoneCountry, phoneDigits);
    if (phoneProblem) next.phone_number = phoneProblem;

    const passwordErrors = validatePasswordClient(password);
    if (passwordErrors.length > 0) next.password = passwordErrors.join(" ");
    if (password !== passwordConfirm) next.password_confirm = "The passwords do not match.";

    if (!universityChoice) next.university = "Choose your university.";
    else if (universityChoice === "other" && !otherUniversity.trim()) {
      next.other_university = "Enter the name of your university.";
    } else if (otherUniversity.trim().length > 150) {
      next.other_university = "Enter the university name (150 characters or fewer).";
    }

    if (!audience) next.audience = "Choose Attendee or Competitor.";
    if (!consent) next.consent = "You must accept the privacy notice and consent to register.";
    if (options && !registrationOpen) {
      next.registration = options.event?.registration_message || "Registration is not open.";
    }
    if (audience && selectedCollege) {
      const option = audience === "COMPETITOR" ? selectedCollege.challenger : selectedCollege.guest;
      if (!option.available) next.audience = option.reason || "This participation type is not available for your university.";
    }

    return next;
  }

  async function submitRegistration() {
    if (submitting) return;
    setError(null);
    const next = validateForm();
    setLocalErrors(next);
    if (Object.keys(next).length > 0) {
      focusFirstError(next);
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      const result = await api.register({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        username: username.trim().replace(/^@/, "").toLowerCase(),
        email: email.trim(),
        phone_number: toE164(phoneCountry, phoneDigits),
        gender,
        password,
        password_confirm: passwordConfirm,
        university: selectedCollege ? selectedCollege.university.id : null,
        other_university: otherSelected ? otherUniversity.trim() : "",
        audience: audience as Audience,
        consent,
      });
      setPassword("");
      setPasswordConfirm("");
      setShowPassword(false);
      setShowPasswordConfirm(false);
      if (result.session) {
        signInWithSession(result.session);
        navigate("/", { replace: true });
      } else {
        navigate("/login", {
          replace: true,
          state: { identifier: result.username, notice: "Account created. Login to open your dashboard." },
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(fieldErrors(err));
        setError(err.message);
        if (err.code === "CSRF_FAILED") setError("Your security token expired. Submit the form again.");
        if (["COMPETITOR_CAPACITY_FULL", "GUEST_CAPACITY_FULL", "ALL_CAPACITY_FULL"].includes(err.code)) {
          await loadOptions();
        }
        if (err.code === "USERNAME_TAKEN") {
          const suggestions = (err.details as { suggestions?: string[] }).suggestions;
          setUsernameState({
            username: username.trim().toLowerCase(),
            available: false,
            message: "Username is already taken.",
            suggestions: suggestions ?? [],
          });
          document.getElementById("username")?.focus();
        }
        if (err.code === "EMAIL_ACCOUNT_EXISTS") document.getElementById("register_email")?.focus();
        if (["COMPETITION_NOT_CONFIGURED", "REGISTRATION_NOT_OPEN"].includes(err.code)) await loadOptions();
      } else {
        setError("Registration could not be completed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void submitRegistration();
  }

  const submitDisabled = submitting || optionsLoading || optionsError !== null || Boolean(options && !registrationOpen);
  const usernameTaken =
    usernameState !== null &&
    !usernameState.available &&
    (usernameState.message === "Username is already taken." || usernameState.message.toLowerCase().includes("taken"));

  return (
    <form className="ctf-form ctf-register" onSubmit={handleSubmit} noValidate>
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {errors.non_field_errors && <FieldError messages={errors.non_field_errors} />}
        {options && !registrationOpen && (
          <div className="alert alert-error" role="alert">
            {options.event?.registration_message || "Registration is not open."}
          </div>
        )}

        <div className="ctf-register-fields">
          <div className="ctf-row two">
            <div className="ctf-field">
              <label htmlFor="first_name">First name</label>
              <input
                id="first_name"
                name="first_name"
                autoComplete="given-name"
                required
                maxLength={150}
                value={firstName}
                onChange={(e) => {
                  setFirstName(e.target.value);
                  clearFieldError("first_name");
                }}
                aria-invalid={Boolean(localErrors.first_name || errors.first_name?.length)}
              />
              <FieldError messages={localErrors.first_name ? [localErrors.first_name] : errors.first_name} />
            </div>

            <div className="ctf-field">
              <label htmlFor="last_name">Last name</label>
              <input
                id="last_name"
                name="last_name"
                autoComplete="family-name"
                required
                maxLength={150}
                value={lastName}
                onChange={(e) => {
                  setLastName(e.target.value);
                  clearFieldError("last_name");
                }}
                aria-invalid={Boolean(localErrors.last_name || errors.last_name?.length)}
              />
              <FieldError messages={localErrors.last_name ? [localErrors.last_name] : errors.last_name} />
            </div>
          </div>

          <div className="ctf-field">
            <label htmlFor="username">Username</label>
            <div className="username-check">
              <span className="input-prefix" aria-hidden="true">
                @
              </span>
              <input
                id="username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                maxLength={30}
                placeholder="shadow"
                value={username}
                onChange={(e) => {
                  setUsername(e.target.value);
                  clearFieldError("username");
                }}
                aria-invalid={Boolean(localErrors.username || errors.username?.length || usernameTaken)}
                aria-describedby="username-status"
              />
            </div>
            <div id="username-status" className="ctf-username-status" aria-live="polite">
              {usernameChecking ? <p className="ctf-username-checking">Checking…</p> : null}
              {!usernameChecking && usernameError ? (
                <p className="field-error">
                  {usernameError}{" "}
                  <button
                    type="button"
                    className="link-button ctf-inline-link"
                    onClick={() => setUsernameRetry((value) => value + 1)}
                  >
                    Try again
                  </button>
                </p>
              ) : null}
              {!usernameChecking && !usernameError && usernameState ? (
                usernameState.available ? (
                  <p className="field-success">Available</p>
                ) : (
                  <>
                    <p className="field-error">
                      {usernameTaken ? "Unavailable. Username is already taken." : usernameState.message}
                    </p>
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
              ) : null}
            </div>
            <FieldError messages={localErrors.username ? [localErrors.username] : errors.username} />
          </div>

          <div className="ctf-field">
            <label htmlFor="register_email">Email address</label>
            <input
              id="register_email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFieldError("email");
              }}
              aria-invalid={Boolean(localErrors.email || errors.email?.length)}
            />
            <FieldError messages={localErrors.email ? [localErrors.email] : errors.email} />
          </div>

          <div className="ctf-field">
            <label htmlFor="phone_number">Phone number</label>
            <PhoneInput
              id="phone_number"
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
              invalid={Boolean(localErrors.phone_number || errors.phone_number?.length)}
            />
            <FieldError messages={localErrors.phone_number ? [localErrors.phone_number] : errors.phone_number} />
          </div>

          <div className="ctf-field">
            <label htmlFor="university">University</label>
            <select
              id="university"
              name="university"
              required
              value={universityChoice}
              onChange={(e) => {
                setUniversityChoice(e.target.value);
                clearFieldError("university");
                clearFieldError("other_university");
              }}
              disabled={optionsLoading || optionsError !== null || !options}
              aria-invalid={Boolean(localErrors.university || errors.university?.length)}
            >
              <option value="">{optionsLoading ? "Loading universities…" : "Select your university"}</option>
              {universityOptions.map((item) => (
                <option key={item.university.id} value={String(item.university.id)}>
                  {item.university.short_name} — {item.university.name}
                </option>
              ))}
              <option value="other">Other — enter your university name</option>
            </select>
            {optionsError && (
              <div className="alert alert-error alert-retry" role="alert">
                <span>{optionsError}</span>
                <button type="button" className="button button-secondary button-small" onClick={() => void loadOptions()}>
                  Try again
                </button>
              </div>
            )}
            <FieldError messages={localErrors.university ? [localErrors.university] : errors.university} />
          </div>

          {otherSelected && (
            <div className="ctf-field ctf-other-field">
              <label htmlFor="other_university">University name</label>
              <input
                id="other_university"
                name="other_university"
                required
                maxLength={150}
                placeholder="Enter your university or college"
                value={otherUniversity}
                onChange={(e) => {
                  setOtherUniversity(e.target.value);
                  clearFieldError("other_university");
                }}
                aria-invalid={Boolean(localErrors.other_university || errors.other_university?.length)}
              />
              <FieldError
                messages={localErrors.other_university ? [localErrors.other_university] : errors.other_university}
              />
            </div>
          )}

          <fieldset className="ctf-field ctf-fieldset">
            <legend>Gender</legend>
            <div className="ctf-radio-inline">
              {([
                ["MALE", "Male"],
                ["FEMALE", "Female"],
                ["RATHER_NOT_SAY", "Rather not say"],
              ] as Array<[Gender, string]>).map(([value, label]) => (
                <label key={value} className="ctf-radio-row ctf-radio-row-inline">
                  <input
                    id={`gender_${value.toLowerCase()}`}
                    type="radio"
                    name="gender"
                    value={value}
                    checked={gender === value}
                    onChange={() => setGender(value)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <FieldError messages={errors.gender} />
          </fieldset>

          <fieldset className="ctf-field ctf-fieldset">
            <legend>Participation type</legend>
            <div className="ctf-audience-options">
              <label
                className={`ctf-audience-option${audience === "COMPETITOR" ? " is-selected" : ""}`}
              >
                <input
                  id="audience_competitor"
                  type="radio"
                  name="audience"
                  value="COMPETITOR"
                  checked={audience === "COMPETITOR"}
                  disabled={Boolean(selectedCollege && !selectedCollege.challenger.available)}
                  onChange={() => {
                    setAudience("COMPETITOR");
                    clearFieldError("audience");
                  }}
                />
                <span className="ctf-audience-copy">
                  <strong>Competitor</strong>
                  {selectedCollege && (
                    <small>
                      {remainingLabel(selectedCollege.challenger.remaining, selectedCollege.challenger.unlimited)}
                    </small>
                  )}
                </span>
                {selectedCollege && (
                  <span className={selectedCollege.challenger.available ? "status-dot available" : "status-dot full"}>
                    {selectedCollege.challenger.available ? "Available" : "Full"}
                  </span>
                )}
              </label>

              <label
                className={`ctf-audience-option${audience === "GUEST" ? " is-selected" : ""}`}
              >
                <input
                  id="audience_guest"
                  type="radio"
                  name="audience"
                  value="GUEST"
                  checked={audience === "GUEST"}
                  disabled={Boolean(selectedCollege && !selectedCollege.guest.available)}
                  onChange={() => {
                    setAudience("GUEST");
                    clearFieldError("audience");
                  }}
                />
                <span className="ctf-audience-copy">
                  <strong>Attendee</strong>
                  {selectedCollege && (
                    <small>
                      {remainingLabel(selectedCollege.guest.remaining, selectedCollege.guest.unlimited)}
                    </small>
                  )}
                </span>
                {selectedCollege && (
                  <span className={selectedCollege.guest.available ? "status-dot available" : "status-dot full"}>
                    {selectedCollege.guest.available ? "Available" : "Full"}
                  </span>
                )}
              </label>
            </div>
            <FieldError messages={localErrors.audience ? [localErrors.audience] : errors.audience} />
          </fieldset>

          <div className="ctf-field">
            <label htmlFor="password">Password</label>
            <div className="ctf-password">
              <input
                id="password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={15}
                maxLength={1024}
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  clearFieldError("password");
                }}
                aria-invalid={Boolean(localErrors.password || errors.password?.length)}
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
            <PasswordStrengthMeter password={password} />
            <FieldError messages={localErrors.password ? [localErrors.password] : errors.password} />
          </div>

          <div className="ctf-field">
            <label htmlFor="password_confirm">Confirm password</label>
            <div className="ctf-password">
              <input
                id="password_confirm"
                name="password_confirm"
                type={showPasswordConfirm ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={15}
                maxLength={1024}
                value={passwordConfirm}
                onChange={(e) => {
                  setPasswordConfirm(e.target.value);
                  clearFieldError("password_confirm");
                }}
                aria-invalid={Boolean(localErrors.password_confirm || errors.password_confirm?.length)}
              />
              <button
                type="button"
                className="ctf-password-toggle"
                onClick={() => setShowPasswordConfirm((value) => !value)}
                aria-label={showPasswordConfirm ? "Hide confirm password" : "Show confirm password"}
                aria-pressed={showPasswordConfirm}
              >
                {showPasswordConfirm ? <EyeOffIcon /> : <EyeIcon />}
              </button>
            </div>
            <FieldError
              messages={localErrors.password_confirm ? [localErrors.password_confirm] : errors.password_confirm}
            />
          </div>

          <div className="ctf-consent-block">
            <div className="ctf-consent">
              <input
                id="consent"
                name="consent"
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  clearFieldError("consent");
                }}
                aria-invalid={Boolean(localErrors.consent || errors.consent?.length)}
              />
              <label htmlFor="consent">
                I agree that KIUT Digital Club may store my registration details to administer this competition.
              </label>
            </div>
            <FieldError messages={localErrors.consent ? [localErrors.consent] : errors.consent} />
          </div>
        </div>

        <button className="ctf-submit ctf-submit-full ctf-register-submit" type="submit" disabled={submitDisabled}>
          {submitting ? "Creating account…" : "Create account"}
        </button>
        <p className="ctf-auth-switch-bottom">
          Already have an account? <Link to="/login">Login</Link>
        </p>
      </form>
  );
}

export default function RegisterPage() {
  return (
    <div className="ctf-auth-content" data-auth-page="register">
      <div className="ctf-auth-form-wrap wide">
        <header className="ctf-auth-head">
          <h1>Create account</h1>
        </header>
        <div className="ctf-auth-body">
          <RegisterForm />
        </div>
      </div>
    </div>
  );
}
