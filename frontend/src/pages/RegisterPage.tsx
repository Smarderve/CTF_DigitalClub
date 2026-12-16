import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import type { University } from "../api/types";
import { AuthLayout, FieldError } from "../components/Layout";

type Audience = "COMPETITOR" | "GUEST";

export default function RegisterPage() {
  const [audience, setAudience] = useState<Audience>("COMPETITOR");
  const [universities, setUniversities] = useState<University[]>([]);
  const [universitiesError, setUniversitiesError] = useState<string | null>(null);
  const [loadingUniversities, setLoadingUniversities] = useState(true);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [universityId, setUniversityId] = useState("");
  const [registrationNumber, setRegistrationNumber] = useState("");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [success, setSuccess] = useState<{ email: string; category: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getUniversities()
      .then((data) => {
        if (cancelled) return;
        setUniversities(data.results);
        if (data.results.length > 0) setUniversityId(String(data.results[0].id));
      })
      .catch(() => {
        if (!cancelled) setUniversitiesError("Universities could not be loaded. Refresh the page to try again.");
      })
      .finally(() => {
        if (!cancelled) setLoadingUniversities(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setErrors({});
    setSubmitting(true);
    try {
      const result = await api.register({
        audience,
        full_name: fullName,
        email,
        password,
        password_confirm: passwordConfirm,
        university: Number(universityId),
        ...(audience === "COMPETITOR" ? { registration_number: registrationNumber } : {}),
        consent,
      });
      setSuccess({ email: result.email, category: result.account_category });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(fieldErrors(err));
        setError(err.message);
        if (err.code === "CSRF_FAILED") setError("Your security token expired. Submit the form again.");
      } else {
        setError("Registration could not be completed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <AuthLayout title="Registration received." intro="Your account is ready. Sign in to continue to KIUT Cyber CTF.">
        <div className="form-panel" aria-live="polite">
          <p className="eyebrow success-text">Account created</p>
          <h2>Welcome, {success.category === "GUEST" ? "guest" : "competitor"}.</h2>
          <p>
            The account for <strong>{success.email}</strong> is active. Sign in with the password you chose.
          </p>
          <Link className="button" to="/login" state={{ email: success.email, notice: "Registration complete. Sign in to continue." }}>
            Go to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your account."
      intro="Register as a competitor to play, or as a guest to follow the competition. Enter only the details the organisers need."
      aside={
        <ul className="aside-list">
          <li>One account for competitors, guests and administrators.</li>
          <li>Passwords are hashed with Argon2id and never stored as plain text.</li>
          <li>Registration is protected by a CSRF token and server-side validation.</li>
        </ul>
      }
    >
      <form className="form-panel" onSubmit={handleSubmit} noValidate>
        <div className="form-head">
          <p className="eyebrow">Account registration</p>
          <h2>Register</h2>
          <p className="muted">Already registered? <Link to="/login">Sign in</Link>.</p>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <fieldset className="segmented">
          <legend>Register as</legend>
          <div className="segmented-options">
            <button
              type="button"
              className={audience === "COMPETITOR" ? "segment active" : "segment"}
              aria-pressed={audience === "COMPETITOR"}
              onClick={() => setAudience("COMPETITOR")}
            >
              Competitor
              <small>Play challenges and submit flags</small>
            </button>
            <button
              type="button"
              className={audience === "GUEST" ? "segment active" : "segment"}
              aria-pressed={audience === "GUEST"}
              onClick={() => setAudience("GUEST")}
            >
              Guest
              <small>Follow the live competition</small>
            </button>
          </div>
        </fieldset>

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
            aria-invalid={Boolean(errors.full_name)}
          />
          <FieldError messages={errors.full_name} />
        </div>

        <div className="field">
          <label htmlFor="email">Email address</label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={Boolean(errors.email)}
          />
          <FieldError messages={errors.email} />
        </div>

        <div className="field">
          <label htmlFor="university">University</label>
          <select
            id="university"
            name="university"
            required
            value={universityId}
            onChange={(e) => setUniversityId(e.target.value)}
            disabled={loadingUniversities || universities.length === 0}
            aria-invalid={Boolean(errors.university)}
          >
            {loadingUniversities && <option value="">Loading universities…</option>}
            {!loadingUniversities && universities.length === 0 && <option value="">No universities available</option>}
            {universities.map((university) => (
              <option key={university.id} value={university.id}>
                {university.short_name} — {university.name}
              </option>
            ))}
          </select>
          {universitiesError && <p className="field-error">{universitiesError}</p>}
          {!loadingUniversities && !universitiesError && universities.length === 0 && (
            <p className="field-error">No universities are configured yet. Ask an administrator to add them.</p>
          )}
          <FieldError messages={errors.university} />
        </div>

        {audience === "COMPETITOR" && (
          <div className="field">
            <label htmlFor="registration_number">Student ID or registration number</label>
            <input
              id="registration_number"
              name="registration_number"
              required
              maxLength={64}
              value={registrationNumber}
              onChange={(e) => setRegistrationNumber(e.target.value)}
              aria-invalid={Boolean(errors.registration_number)}
            />
            <FieldError messages={errors.registration_number} />
          </div>
        )}

        <div className="field-row">
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(errors.password)}
            />
            <p className="hint">At least 12 characters. Avoid common or personal passwords.</p>
            <FieldError messages={errors.password} />
          </div>
          <div className="field">
            <label htmlFor="password_confirm">Confirm password</label>
            <input
              id="password_confirm"
              name="password_confirm"
              type="password"
              autoComplete="new-password"
              required
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              aria-invalid={Boolean(errors.password_confirm)}
            />
            <FieldError messages={errors.password_confirm} />
          </div>
        </div>

        <div className="checkbox-row">
          <input
            id="consent"
            name="consent"
            type="checkbox"
            checked={consent}
            onChange={(e) => setConsent(e.target.checked)}
            aria-invalid={Boolean(errors.consent)}
          />
          <label htmlFor="consent">
            I agree that KIUT Digital Club may store my registration details to administer this competition. Identity
            documents are requested only when an event requires them.
          </label>
        </div>
        <FieldError messages={errors.consent} />
        {errors.non_field_errors && <FieldError messages={errors.non_field_errors} />}

        <button className="button button-full" type="submit" disabled={submitting || loadingUniversities || universities.length === 0}>
          {submitting ? "Creating account…" : "Create account"}
        </button>
      </form>
    </AuthLayout>
  );
}
