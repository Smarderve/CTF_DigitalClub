import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import { PASSWORD_HINT, validatePasswordClient } from "../passwordValidation";
import type { CollegeOption, EventPublic, EventRegistrationOptions, UsernameAvailability } from "../api/types";
import { AuthLayout, FieldError } from "../components/Layout";

type Audience = "COMPETITOR" | "GUEST";

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const ACCEPTED_IMAGE_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

function formatRemaining(remaining: number | null, unlimited: boolean) {
  if (unlimited || remaining === null) return "Unlimited positions";
  if (remaining === 0) return "0 positions remaining";
  return `${remaining} ${remaining === 1 ? "position" : "positions"} remaining`;
}

export default function RegisterPage() {
  const [searchParams] = useSearchParams();
  const initialEvent = searchParams.get("event") ?? "";
  const [stage, setStage] = useState<1 | 2>(1);
  const [events, setEvents] = useState<EventPublic[]>([]);
  const [eventSlug, setEventSlug] = useState(initialEvent);
  const [options, setOptions] = useState<EventRegistrationOptions | null>(null);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [eventsLoading, setEventsLoading] = useState(true);

  const [fullName, setFullName] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [universityId, setUniversityId] = useState("");
  const [collegeIdFile, setCollegeIdFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [consent, setConsent] = useState(false);
  const [audience, setAudience] = useState<Audience | null>(null);
  const [audienceError, setAudienceError] = useState<string | null>(null);
  const [showContact, setShowContact] = useState(false);

  const [usernameState, setUsernameState] = useState<UsernameAvailability | null>(null);
  const [usernameChecking, setUsernameChecking] = useState(false);
  const [usernameError, setUsernameError] = useState<string | null>(null);
  const usernameRequest = useRef(0);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [success, setSuccess] = useState<{
    username: string;
    email: string;
    category: string;
    status: string;
  } | null>(null);
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({});

  const loadOptions = useCallback(async (slug: string): Promise<EventRegistrationOptions | null> => {
    if (!slug) return null;
    setLoadingOptions(true);
    setOptionsError(null);
    try {
      const data = await api.getRegistrationOptions(slug);
      setOptions(data);
      setUniversityId((current) => {
        if (current && data.universities.some((item) => String(item.university.id) === current)) return current;
        return data.universities[0] ? String(data.universities[0].university.id) : "";
      });
      return data;
    } catch (err) {
      setOptions(null);
      setOptionsError(err instanceof ApiError ? err.message : "Registration options could not be loaded.");
      return null;
    } finally {
      setLoadingOptions(false);
    }
  }, []);

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    setOptionsError(null);
    try {
      const data = await api.getEvents();
      setEvents(data.results);
      const open = data.results.find((item) => item.registration_open) ?? data.results[0];
      setEventSlug((current) => {
        if (current && data.results.some((item) => item.slug === current)) return current;
        return open?.slug ?? "";
      });
      if (!open) {
        setOptions(null);
        setLoadingOptions(false);
        setOptionsError("No events are open for registration yet.");
      }
    } catch (err) {
      setEvents([]);
      setOptions(null);
      setLoadingOptions(false);
      setOptionsError(err instanceof ApiError ? err.message : "Events could not be loaded. Try again.");
    } finally {
      setEventsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (!eventSlug) return;
    void loadOptions(eventSlug);
    setStage(1);
    setAudience(null);
  }, [eventSlug, loadOptions]);

  function retryEventLoad() {
    if (events.length === 0) {
      void loadEvents();
    } else if (eventSlug) {
      void loadOptions(eventSlug);
    } else {
      void loadEvents();
    }
  }

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Instagram-style debounced username availability check.
  useEffect(() => {
    const cleaned = username.trim().replace(/^@/, "").toLowerCase();
    setUsernameError(null);
    if (!cleaned) {
      setUsernameState(null);
      setUsernameChecking(false);
      return;
    }
    if (cleaned.length < 3) {
      setUsernameState(null);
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

  const selectedCollege: CollegeOption | null = useMemo(() => {
    if (!options) return null;
    return options.universities.find((item) => String(item.university.id) === universityId) ?? null;
  }, [options, universityId]);

  const bothFull = Boolean(selectedCollege?.both_full && options?.event.registration_open);
  const contact = options?.contact;

  function handleFile(file: File | null) {
    setLocalErrors((current) => {
      const next = { ...current };
      delete next.college_id_image;
      return next;
    });
    setErrors((current) => ({ ...current, college_id_image: [] }));
    if (!file) {
      setCollegeIdFile(null);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(null);
      return;
    }
    const byType = ACCEPTED_IMAGE_TYPES.includes(file.type);
    const byExtension = ACCEPTED_IMAGE_EXTENSIONS.test(file.name);
    if (!byType && !byExtension) {
      setLocalErrors((current) => ({ ...current, college_id_image: "Upload a JPG, JPEG, PNG or WebP image." }));
      return;
    }
    if (file.size <= 0) {
      setLocalErrors((current) => ({ ...current, college_id_image: "The selected image is empty." }));
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setLocalErrors((current) => ({ ...current, college_id_image: "The college ID image must be 5 MB or smaller." }));
      return;
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setCollegeIdFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  }

  async function validateStageOne(): Promise<Record<string, string>> {
    const next: Record<string, string> = {};
    if (!fullName.trim()) next.full_name = "Enter your full name.";
    const cleanedUsername = username.trim().replace(/^@/, "").toLowerCase();
    if (!cleanedUsername) next.username = "Enter a username.";
    else if (!/^[a-z0-9_]{3,30}$/.test(cleanedUsername)) {
      next.username = "Use 3 to 30 letters, numbers or underscores.";
    } else if (usernameState && usernameState.username === cleanedUsername && !usernameState.available) {
      next.username = usernameState.message || "Username is already taken.";
    } else if (!usernameState || usernameState.username !== cleanedUsername || !usernameState.available) {
      try {
        setUsernameChecking(true);
        const result = await api.checkUsername(cleanedUsername);
        setUsernameState(result);
        if (!result.available) next.username = result.message || "Username is already taken.";
      } catch {
        next.username = "Username availability could not be checked. Try again.";
      } finally {
        setUsernameChecking(false);
      }
    }
    if (!email.trim()) next.email = "Enter your email address.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = "Enter a valid email address.";
    if (!registrationNumber.trim()) next.registration_number = "Enter your student ID or college registration number.";
    if (!universityId) next.university = "Choose your college or university.";
    if (!collegeIdFile) next.college_id_image = "Upload a clear image of your college ID.";
    const passwordErrors = validatePasswordClient(password);
    if (passwordErrors.length > 0) next.password = passwordErrors.join(" ");
    if (password !== passwordConfirm) next.password_confirm = "The passwords do not match.";
    if (!consent) next.consent = "You must accept the privacy notice and consent to register.";
    return next;
  }

  async function handleNext(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});
    const next = await validateStageOne();
    setLocalErrors(next);
    if (Object.keys(next).length > 0) return;
    if (!eventSlug) {
      setError("No event is available for registration yet. Try again shortly.");
      return;
    }
    const latest = await loadOptions(eventSlug);
    if (!latest) {
      setError("Registration options could not be loaded. Check your connection and try again.");
      return;
    }
    if (!latest.event.registration_open) {
      setOptionsError(latest.event.registration_message || "Registration is not open for this event.");
      return;
    }
    setStage(2);
    setAudience(null);
    setAudienceError(null);
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});
    setAudienceError(null);
    if (!audience) {
      setAudienceError("Choose Challenger or Guest to continue.");
      return;
    }
    if (!selectedCollege || !eventSlug || !collegeIdFile) {
      setError("Your college or college ID is missing. Return to step 1.");
      return;
    }
    setSubmitting(true);
    try {
      const result = await api.register({
        event: eventSlug,
        audience,
        full_name: fullName.trim(),
        username: username.trim().replace(/^@/, "").toLowerCase(),
        email: email.trim(),
        password,
        password_confirm: passwordConfirm,
        university: selectedCollege.university.id,
        registration_number: registrationNumber.trim(),
        college_id_image: collegeIdFile,
        consent,
      });
      setSuccess({
        username: result.username,
        email: result.email,
        category: result.account_category,
        status: result.application?.status ?? result.account_status,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(fieldErrors(err));
        setError(err.message);
        if (err.code === "CSRF_FAILED") setError("Your security token expired. Submit the form again.");
        if (err.code === "COMPETITOR_CAPACITY_FULL" || err.code === "GUEST_CAPACITY_FULL" || err.code === "ALL_CAPACITY_FULL") {
          await loadOptions(eventSlug);
        }
        if (err.code === "USERNAME_TAKEN") {
          const suggestions = (err.details as { suggestions?: string[] }).suggestions;
          setUsernameState({
            username: username.trim().toLowerCase(),
            available: false,
            message: "Username is already taken.",
            suggestions: suggestions ?? [],
          });
        }
      } else {
        setError("Registration could not be completed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <AuthLayout
        title="Application received."
        intro="Your place is reserved while the organisers verify your college ID. Sign in to follow your application status."
      >
        <div className="form-panel" aria-live="polite">
          <p className="eyebrow success-text">Registration complete</p>
          <h2>Welcome, {success.category === "GUEST" ? "guest" : "challenger"}.</h2>
          <p>
            Your account <strong>{success.username}</strong> was created. Your application is{" "}
            <strong>under review</strong>. You can sign in now to see your status. Challenges and competition
            privileges stay locked until an administrator approves your application.
          </p>
          <p className="hint">Email: {success.email}</p>
          <Link
            className="button"
            to="/login"
            state={{
              identifier: success.username,
              notice: "Registration complete. Sign in to follow your application.",
            }}
          >
            Go to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
          <AuthLayout
        wide
        title="Register for the competition."
        intro="Create your account and tell us about your college. Then choose how you want to take part. Your place is reserved while the organisers verify your college ID."
        aside={
          <ul className="aside-list">
            <li>Your username is your public competition identity.</li>
            <li>Challenger and Guest positions are separate for each college.</li>
            <li>Your college ID is stored privately and seen only by authorised verification staff.</li>
          </ul>
        }
      >
        <form className="form-panel form-panel-wide" onSubmit={stage === 1 ? handleNext : handleSubmit} noValidate>
        <div className="form-head form-head-compact">
          <p className="form-switch">
            Already registered? <Link to="/login">Sign in</Link>.
          </p>
        </div>

        <ol className="wizard-steps" aria-label="Registration steps">
          <li className={stage === 1 ? "active" : "complete"} aria-current={stage === 1 ? "step" : undefined}>
            <span className="step-number">1</span>
            <span>
              <strong>Account and college</strong>
              <small>Your details and college ID</small>
            </span>
          </li>
          <li className={stage === 2 ? "active" : undefined} aria-current={stage === 2 ? "step" : undefined}>
            <span className="step-number">2</span>
            <span>
              <strong>Choose how to participate</strong>
              <small>Challenger or Guest</small>
            </span>
          </li>
        </ol>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {stage === 1 && (
          <>
            <div className="field">
              <label htmlFor="register_event">Event</label>
              <select
                id="register_event"
                value={eventSlug}
                onChange={(e) => setEventSlug(e.target.value)}
                disabled={eventsLoading || events.length === 0}
              >
                {events.length === 0 && <option value="">{eventsLoading ? "Loading events…" : "No events available"}</option>}
                {events.map((item) => (
                  <option key={item.slug} value={item.slug}>
                    {item.name} {item.registration_open ? "— registration open" : `— ${item.registration_message || "not open"}`}
                  </option>
                ))}
              </select>
              {events.length > 1 && <p className="hint">Choose the event you want to register for.</p>}
            </div>

            {optionsError && (
              <div className="alert alert-error alert-retry" role="alert">
                <span>{optionsError}</span>
                <button type="button" className="button button-secondary button-small" onClick={retryEventLoad}>
                  Try again
                </button>
              </div>
            )}
            {!optionsError && options && !options.event.registration_open && (
              <div className="alert alert-error" role="alert">
                {options.event.registration_message || "Registration is not open for this event."}
              </div>
            )}

            <div className="field">
              <label htmlFor="full_name">Full name</label>
              <input
                id="full_name"
                name="full_name"
                autoComplete="name"
                required
                maxLength={150}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                aria-invalid={Boolean(localErrors.full_name || errors.full_name)}
              />
              <FieldError messages={localErrors.full_name ? [localErrors.full_name] : errors.full_name} />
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
                  onChange={(e) => setUsername(e.target.value)}
                  aria-invalid={Boolean(localErrors.username || errors.username || (usernameState && !usernameState.available))}
                  aria-describedby="username-feedback"
                />
              </div>
              <p className="hint">3 to 30 letters, numbers or underscores. This is your public competition identity.</p>
              {usernameChecking && <p className="hint" id="username-feedback">Checking username…</p>}
              {!usernameChecking && usernameState && (
                <div id="username-feedback" aria-live="polite">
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
                              onClick={() => {
                                setUsername(suggestion);
                                setUsernameState(null);
                              }}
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
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={Boolean(localErrors.email || errors.email)}
              />
              <FieldError messages={localErrors.email ? [localErrors.email] : errors.email} />
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="registration_number">Student/college registration ID</label>
                <input
                  id="registration_number"
                  name="registration_number"
                  required
                  maxLength={64}
                  value={registrationNumber}
                  onChange={(e) => setRegistrationNumber(e.target.value)}
                  aria-invalid={Boolean(localErrors.registration_number || errors.registration_number)}
                />
                <FieldError
                  messages={localErrors.registration_number ? [localErrors.registration_number] : errors.registration_number}
                />
              </div>
              <div className="field">
                <label htmlFor="university">College or university</label>
                <select
                  id="university"
                  name="university"
                  required
                  value={universityId}
                  onChange={(e) => setUniversityId(e.target.value)}
                  disabled={loadingOptions || !options || options.universities.length === 0}
                  aria-invalid={Boolean(localErrors.university || errors.university)}
                >
                  {loadingOptions && <option value="">Loading colleges…</option>}
                  {!loadingOptions && options?.universities.length === 0 && <option value="">No colleges configured</option>}
                  {options?.universities.map((item) => (
                    <option key={item.university.id} value={item.university.id}>
                      {item.university.short_name} — {item.university.name}
                    </option>
                  ))}
                </select>
                <FieldError messages={localErrors.university ? [localErrors.university] : errors.university} />
              </div>
            </div>

            <div className="field">
              <span className="label-text">College ID image (required)</span>
              <div className="upload-box">
                {previewUrl ? (
                  <div className="upload-preview">
                    <img src={previewUrl} alt="Selected college ID preview" />
                    <div className="upload-actions">
                      <p className="muted">{collegeIdFile?.name}</p>
                      <label className="button button-secondary button-small" htmlFor="college_id_replace">
                        Replace image
                      </label>
                    </div>
                  </div>
                ) : (
                  <label className="upload-drop" htmlFor="college_id_input">
                    <strong>Upload your college ID</strong>
                    <span className="muted">JPG, JPEG, PNG or WebP · up to 5 MB</span>
                    <span className="button button-secondary button-small">Choose image</span>
                  </label>
                )}
                <input
                  id={previewUrl ? "college_id_replace" : "college_id_input"}
                  className="visually-hidden"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  onChange={(e) => handleFile(e.target.files?.[0] ?? null)}
                  aria-invalid={Boolean(localErrors.college_id_image || errors.college_id_image)}
                />
              </div>
              <p className="hint">The original image is stored privately. Only authorised verification staff can open it.</p>
              <FieldError
                messages={localErrors.college_id_image ? [localErrors.college_id_image] : errors.college_id_image}
              />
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
                  onChange={(e) => setPassword(e.target.value)}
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
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  aria-invalid={Boolean(localErrors.password_confirm || errors.password_confirm)}
                />
                <FieldError
                  messages={localErrors.password_confirm ? [localErrors.password_confirm] : errors.password_confirm}
                />
              </div>
            </div>

            <div className="checkbox-row">
              <input
                id="consent"
                name="consent"
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                aria-invalid={Boolean(localErrors.consent || errors.consent)}
              />
              <label htmlFor="consent">
                I agree that KIUT Digital Club may store my registration details and college ID to verify my student status
                and administer this competition.
              </label>
            </div>
            <FieldError messages={localErrors.consent ? [localErrors.consent] : errors.consent} />

            <button
              className="button button-full button-lg"
              type="submit"
              disabled={loadingOptions || eventsLoading || !eventSlug || !options?.event.registration_open}
            >
              Next
            </button>
          </>
        )}

        {stage === 2 && selectedCollege && (
          <>
            <div className="selection-summary">
              <p className="eyebrow">Your selected college</p>
              <h3>{selectedCollege.university.short_name}</h3>
              <p className="muted">{selectedCollege.university.name}</p>
              <p className="hint">
                Account: <strong>@{username.trim().replace(/^@/, "").toLowerCase()}</strong> · {fullName.trim()}
              </p>
            </div>

            {loadingOptions && <p className="muted">Refreshing positions…</p>}
            {!options?.event.registration_open && (
              <div className="alert alert-error" role="alert">
                {options?.event.registration_message || "Registration is not open for this event."}
              </div>
            )}

            {!bothFull && options?.event.registration_open && (
              <div className="field">
                <span className="label-text">Choose how to participate</span>
                <div className="participation-options" role="radiogroup" aria-label="Participation type">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={audience === "COMPETITOR"}
                    className={`participation-card${audience === "COMPETITOR" ? " selected" : ""}`}
                    disabled={!selectedCollege.challenger.available}
                    onClick={() => {
                      setAudience("COMPETITOR");
                      setAudienceError(null);
                    }}
                  >
                    <span className="participation-head">
                      <strong>Challenger</strong>
                      <span className={selectedCollege.challenger.available ? "status-dot available" : "status-dot full"}>
                        {selectedCollege.challenger.available ? "Available" : "Fully Booked"}
                      </span>
                    </span>
                    <span className="muted">Compete in the CTF, solve challenges, submit flags and join the leaderboard.</span>
                    <span className="participation-count">
                      {formatRemaining(selectedCollege.challenger.remaining, selectedCollege.challenger.unlimited)}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={audience === "GUEST"}
                    className={`participation-card${audience === "GUEST" ? " selected" : ""}`}
                    disabled={!selectedCollege.guest.available}
                    onClick={() => {
                      setAudience("GUEST");
                      setAudienceError(null);
                    }}
                  >
                    <span className="participation-head">
                      <strong>Guest</strong>
                      <span className={selectedCollege.guest.available ? "status-dot available" : "status-dot full"}>
                        {selectedCollege.guest.available ? "Available" : "Fully Booked"}
                      </span>
                    </span>
                    <span className="muted">Attend and follow the competition without competing as a challenger.</span>
                    <span className="participation-count">
                      {formatRemaining(selectedCollege.guest.remaining, selectedCollege.guest.unlimited)}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {!bothFull && options?.event.registration_open && (
              <div className="table-wrap">
                <table className="data-table position-table">
                  <thead>
                    <tr>
                      <th>Participation</th>
                      <th>Remaining positions</th>
                      <th>Availability</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>Challenger</td>
                      <td>
                        {selectedCollege.challenger.unlimited
                          ? "Unlimited"
                          : `${selectedCollege.challenger.remaining ?? 0} positions remaining`}
                      </td>
                      <td>
                        <span
                          className={
                            selectedCollege.challenger.available ? "status-dot available" : "status-dot full"
                          }
                        >
                          {selectedCollege.challenger.available ? "Available" : "Fully Booked"}
                        </span>
                      </td>
                    </tr>
                    <tr>
                      <td>Guest</td>
                      <td>
                        {selectedCollege.guest.unlimited
                          ? "Unlimited"
                          : `${selectedCollege.guest.remaining ?? 0} positions remaining`}
                      </td>
                      <td>
                        <span className={selectedCollege.guest.available ? "status-dot available" : "status-dot full"}>
                          {selectedCollege.guest.available ? "Available" : "Fully Booked"}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {bothFull && (
              <div className="capacity-message" role="alert">
                <p className="eyebrow error-text">No Positions Available</p>
                <h3>There are currently no remaining positions for your college.</h3>
                <p>
                  Please contact KIUT Digital Club leadership to enquire about additional allocation.
                </p>
                {contact?.configured ? (
                  <div className="contact-details">
                    {contact.name && <p><strong>{contact.name}</strong></p>}
                    {contact.note && <p>{contact.note}</p>}
                    {contact.email && (
                      <p>
                        Email: <a href={`mailto:${contact.email}`}>{contact.email}</a>
                      </p>
                    )}
                    {contact.phone && (
                      <p>
                        Phone: <a href={`tel:${contact.phone}`}>{contact.phone}</a>
                      </p>
                    )}
                    <div className="actions">
                      {contact.email && (
                        <a className="button" href={`mailto:${contact.email}`}>
                          Contact Leadership
                        </a>
                      )}
                      {contact.phone && (
                        <a className="button button-secondary" href={`tel:${contact.phone}`}>
                          Call Leadership
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="hint">
                      Contact details for this event have not been configured. Ask KIUT Digital Club leadership for the
                      current contact route.
                    </p>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => setShowContact((value) => !value)}
                      aria-expanded={showContact}
                    >
                      Contact Leadership
                    </button>
                    {showContact && (
                      <p className="hint">
                        Contact KIUT Digital Club leadership at the event desk or through the event organisers. No
                        additional phone number or email has been published for this event.
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {audienceError && <p className="field-error" role="alert">{audienceError}</p>}
            {errors.non_field_errors && <FieldError messages={errors.non_field_errors} />}
            {errors.audience && <FieldError messages={errors.audience} />}

            <div className="actions">
              <button type="button" className="button button-secondary" onClick={() => setStage(1)} disabled={submitting}>
                Back
              </button>
              <button
                className="button"
                type="submit"
                disabled={submitting || bothFull || !options?.event.registration_open}
              >
                {submitting ? "Submitting application…" : "Submit application"}
              </button>
            </div>
          </>
        )}
      </form>
    </AuthLayout>
  );
}
