import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import type { EventRegistrationOptions, UsernameAvailability } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout, FieldError } from "../components/Layout";
import { PASSWORD_HINT, validatePasswordClient } from "../passwordValidation";

type Audience = "COMPETITOR" | "GUEST";
type Step = 1 | 2 | 3 | 4;

const STEPS: Array<{ id: Step; title: string; hint: string }> = [
  { id: 1, title: "Personal information", hint: "Name and username" },
  { id: 2, title: "Contact and security", hint: "Email, phone and password" },
  { id: 3, title: "University", hint: "Choose your institution" },
  { id: 4, title: "Participation", hint: "Attendee or competitor" },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9\s().-]{6,24}$/;

function remainingLabel(remaining: number | null, unlimited: boolean) {
  if (unlimited || remaining === null) return "Unlimited places";
  if (remaining === 0) return "No places remaining";
  return `${remaining} ${remaining === 1 ? "place" : "places"} remaining`;
}

export default function RegisterPage() {
  const navigate = useNavigate();
  const { signInWithSession } = useAuth();
  const [step, setStep] = useState<Step>(1);

  const [options, setOptions] = useState<EventRegistrationOptions | null>(null);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [universityChoice, setUniversityChoice] = useState("");
  const [otherUniversity, setOtherUniversity] = useState("");
  const [audience, setAudience] = useState<Audience | null>(null);
  const [consent, setConsent] = useState(false);

  const [usernameState, setUsernameState] = useState<UsernameAvailability | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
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
    if (!cleaned || cleaned.length < 3) {
      setUsernameChecking(false);
      return;
    }
    const requestId = ++usernameRequest.current;
    setUsernameChecking(true);
    const timer = window.setTimeout(() => {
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
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [username]);

  const selectedCollege = useMemo(() => {
    if (!options || universityChoice === "" || universityChoice === "other") return null;
    return options.universities.find((item) => String(item.university.id) === universityChoice) ?? null;
  }, [options, universityChoice]);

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

  function validateCurrentStep(): boolean {
    const next: Record<string, string> = {};
    if (step === 1) {
      if (!firstName.trim()) next.first_name = "Enter your first name.";
      if (!lastName.trim()) next.last_name = "Enter your last name.";
      const cleaned = username.trim().replace(/^@/, "").toLowerCase();
      if (!cleaned) next.username = "Enter a username.";
      else if (!/^[a-z0-9_]{3,30}$/.test(cleaned)) next.username = "Use 3 to 30 letters, numbers or underscores.";
      else if (usernameState && usernameState.username === cleaned && !usernameState.available) {
        next.username = usernameState.message || "Username is already taken.";
      }
    }
    if (step === 2) {
      if (!EMAIL_RE.test(email.trim())) next.email = "Enter a valid email address.";
      const phone = phoneNumber.trim();
      const digits = phone.replace(/\D/g, "");
      if (!PHONE_RE.test(phone) || digits.length < 7 || digits.length > 15) {
        next.phone_number = "Enter a valid phone number with country code.";
      }
      const passwordErrors = validatePasswordClient(password);
      if (passwordErrors.length > 0) next.password = passwordErrors.join(" ");
      if (password !== passwordConfirm) next.password_confirm = "The passwords do not match.";
    }
    if (step === 3) {
      if (!universityChoice) next.university = "Choose your university.";
      else if (universityChoice === "other" && !otherUniversity.trim()) {
        next.other_university = "Enter the name of your university.";
      } else if (otherUniversity.trim().length > 150) {
        next.other_university = "Enter the university name (150 characters or fewer).";
      }
    }
    if (step === 4) {
      if (!audience) next.audience = "Choose Attendee or Competitor.";
      if (!consent) next.consent = "You must accept the privacy notice and consent to register.";
      if (options && !registrationOpen) next.registration = options.event?.registration_message || "Registration is not open.";
      if (audience && selectedCollege) {
        const option = audience === "COMPETITOR" ? selectedCollege.challenger : selectedCollege.guest;
        if (!option.available) next.audience = option.reason || "This participation type is not available for your university.";
      }
    }
    setLocalErrors(next);
    return Object.keys(next).length === 0;
  }

  async function goNext() {
    setError(null);
    if (!validateCurrentStep()) return;
    if (step < 4) {
      setStep((step + 1) as Step);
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
        phone_number: phoneNumber.trim(),
        password,
        password_confirm: passwordConfirm,
        university: selectedCollege ? selectedCollege.university.id : null,
        other_university: otherSelected ? otherUniversity.trim() : "",
        audience: audience as Audience,
        consent,
      });
      if (result.session) {
        signInWithSession(result.session);
        navigate("/", { replace: true });
      } else {
        navigate("/login", {
          replace: true,
          state: { identifier: result.username, notice: "Account created. Sign in to open your dashboard." },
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
          setStep(1);
        }
        if (err.code === "EMAIL_ACCOUNT_EXISTS") setStep(2);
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
    void goNext();
  }

  return (
    <AuthLayout wide title="Create account" intro="Register for the KIUT Cyber Competition.">
      <form className="form-panel form-panel-wide" onSubmit={handleSubmit} noValidate>
        <div className="form-head form-head-compact">
          <p className="form-switch">
            Already have an account? <Link to="/login">Sign in</Link>.
          </p>
        </div>

        <ol className="wizard-steps" aria-label="Registration steps">
          {STEPS.map((item) => (
            <li
              key={item.id}
              className={step === item.id ? "active" : step > item.id ? "complete" : undefined}
              aria-current={step === item.id ? "step" : undefined}
            >
              <span className="step-number">{item.id}</span>
              <span>
                <strong>{item.title}</strong>
                <small>{item.hint}</small>
              </span>
            </li>
          ))}
        </ol>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {errors.non_field_errors && <FieldError messages={errors.non_field_errors} />}

        {step === 1 && (
          <>
            <div className="field-row">
              <div className="field">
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
                  aria-invalid={Boolean(localErrors.first_name || errors.first_name)}
                />
                <FieldError messages={localErrors.first_name ? [localErrors.first_name] : errors.first_name} />
              </div>
              <div className="field">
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
                  aria-invalid={Boolean(localErrors.last_name || errors.last_name)}
                />
                <FieldError messages={localErrors.last_name ? [localErrors.last_name] : errors.last_name} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="username">Username</label>
              <div className="username-check">
                <span className="input-prefix" aria-hidden="true">@</span>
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
                  aria-invalid={Boolean(localErrors.username || errors.username || (usernameState && !usernameState.available))}
                />
              </div>
              <p className="hint">3 to 30 letters, numbers or underscores. This is your public competition identity.</p>
              {usernameChecking && <p className="hint">Checking username…</p>}
              {!usernameChecking && usernameState && (
                <div aria-live="polite">
                  {usernameState.available ? (
                    <p className="field-success">Username is available.</p>
                  ) : (
                    <>
                      <p className="field-error">{usernameState.message || "Username is already taken."}</p>
                      {usernameState.suggestions.length > 0 && (
                        <div className="suggestion-row" aria-label="Suggested usernames">
                          {usernameState.suggestions.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              className="suggestion-chip"
                              onClick={() => setUsername(suggestion)}
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              <FieldError messages={localErrors.username ? [localErrors.username] : errors.username} />
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <div className="field">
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
                aria-invalid={Boolean(localErrors.email || errors.email)}
              />
              <FieldError messages={localErrors.email ? [localErrors.email] : errors.email} />
            </div>
            <div className="field">
              <label htmlFor="phone_number">Phone number</label>
              <input
                id="phone_number"
                name="phone_number"
                type="tel"
                autoComplete="tel"
                required
                maxLength={32}
                placeholder="+255 700 000 000"
                value={phoneNumber}
                onChange={(e) => {
                  setPhoneNumber(e.target.value);
                  clearFieldError("phone_number");
                }}
                aria-invalid={Boolean(localErrors.phone_number || errors.phone_number)}
              />
              <FieldError messages={localErrors.phone_number ? [localErrors.phone_number] : errors.phone_number} />
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="password">Password</label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    clearFieldError("password");
                  }}
                  aria-invalid={Boolean(localErrors.password || errors.password)}
                />
                <p className="hint">{PASSWORD_HINT}</p>
                <FieldError messages={localErrors.password ? [localErrors.password] : errors.password} />
              </div>
              <div className="field">
                <label htmlFor="password_confirm">Confirm password</label>
                <input
                  id="password_confirm"
                  name="password_confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={passwordConfirm}
                  onChange={(e) => {
                    setPasswordConfirm(e.target.value);
                    clearFieldError("password_confirm");
                  }}
                  aria-invalid={Boolean(localErrors.password_confirm || errors.password_confirm)}
                />
                <FieldError
                  messages={localErrors.password_confirm ? [localErrors.password_confirm] : errors.password_confirm}
                />
              </div>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            {optionsError && (
              <div className="alert alert-error alert-retry" role="alert">
                <span>{optionsError}</span>
                <button type="button" className="button button-secondary button-small" onClick={() => void loadOptions()}>
                  Try again
                </button>
              </div>
            )}
            {optionsLoading && <p className="muted">Loading universities…</p>}
            <div className="field">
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
                aria-invalid={Boolean(localErrors.university || errors.university)}
              >
                <option value="">Select your university</option>
                {options?.universities.map((item) => (
                  <option key={item.university.id} value={String(item.university.id)}>
                    {item.university.short_name} — {item.university.name}
                  </option>
                ))}
                <option value="other">Other — enter your university name</option>
              </select>
              <FieldError messages={localErrors.university ? [localErrors.university] : errors.university} />
            </div>
            {otherSelected && (
              <div className="field">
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
                  aria-invalid={Boolean(localErrors.other_university || errors.other_university)}
                />
                <p className="hint">Your institution will be kept as entered and reviewed with your registration.</p>
                <FieldError
                  messages={localErrors.other_university ? [localErrors.other_university] : errors.other_university}
                />
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            {options && !registrationOpen && (
              <div className="alert alert-error" role="alert">
                {options.event?.registration_message || "Registration is not open."}
              </div>
            )}
            <div className="field">
              <span className="label-text">Participation type</span>
              <div className="participation-options" role="radiogroup" aria-label="Participation type">
                <button
                  type="button"
                  role="radio"
                  aria-checked={audience === "COMPETITOR"}
                  className={`participation-card${audience === "COMPETITOR" ? " selected" : ""}`}
                  disabled={Boolean(selectedCollege && !selectedCollege.challenger.available)}
                  onClick={() => {
                    setAudience("COMPETITOR");
                    clearFieldError("audience");
                  }}
                >
                  <span className="participation-head">
                    <strong>Competitor</strong>
                    {selectedCollege && (
                      <span className={selectedCollege.challenger.available ? "status-dot available" : "status-dot full"}>
                        {selectedCollege.challenger.available ? "Available" : "Full"}
                      </span>
                    )}
                  </span>
                  <span className="muted">Compete in the CTF, solve challenges and submit flags.</span>
                  {selectedCollege && (
                    <span className="participation-count">
                      {remainingLabel(selectedCollege.challenger.remaining, selectedCollege.challenger.unlimited)}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={audience === "GUEST"}
                  className={`participation-card${audience === "GUEST" ? " selected" : ""}`}
                  disabled={Boolean(selectedCollege && !selectedCollege.guest.available)}
                  onClick={() => {
                    setAudience("GUEST");
                    clearFieldError("audience");
                  }}
                >
                  <span className="participation-head">
                    <strong>Attendee</strong>
                    {selectedCollege && (
                      <span className={selectedCollege.guest.available ? "status-dot available" : "status-dot full"}>
                        {selectedCollege.guest.available ? "Available" : "Full"}
                      </span>
                    )}
                  </span>
                  <span className="muted">Attend and follow the competition without competing.</span>
                  {selectedCollege && (
                    <span className="participation-count">
                      {remainingLabel(selectedCollege.guest.remaining, selectedCollege.guest.unlimited)}
                    </span>
                  )}
                </button>
              </div>
              {otherSelected && (
                <p className="hint">Places for an unlisted institution are checked when you submit.</p>
              )}
              <FieldError messages={localErrors.audience ? [localErrors.audience] : errors.audience} />
            </div>

            <div className="checkbox-row">
              <input
                id="consent"
                name="consent"
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  setConsent(e.target.checked);
                  clearFieldError("consent");
                }}
                aria-invalid={Boolean(localErrors.consent || errors.consent)}
              />
              <label htmlFor="consent">
                I agree that KIUT Digital Club may store my registration details to administer this competition.
              </label>
            </div>
            <FieldError messages={localErrors.consent ? [localErrors.consent] : errors.consent} />
          </>
        )}

        <div className="actions">
          {step > 1 && (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => {
                setError(null);
                setLocalErrors({});
                setStep((step - 1) as Step);
              }}
              disabled={submitting}
            >
              Back
            </button>
          )}
          {step < 4 ? (
            <button
              className="button"
              type="submit"
              disabled={step === 3 && (optionsLoading || optionsError !== null)}
            >
              Next
            </button>
          ) : (
            <button className="button" type="submit" disabled={submitting || Boolean(options && !registrationOpen)}>
              {submitting ? "Creating account…" : "Create account"}
            </button>
          )}
        </div>
      </form>
    </AuthLayout>
  );
}
