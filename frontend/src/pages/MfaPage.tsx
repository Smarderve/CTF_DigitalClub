import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import type { MfaEnrollResponse } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { AuthLayout, FieldError } from "../components/Layout";

export default function MfaPage() {
  const { mfaChallenge, completeMfa, clearMfaChallenge, session } = useAuth();
  const navigate = useNavigate();
  const [enrollment, setEnrollment] = useState<MfaEnrollResponse | null>(null);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [enrolling, setEnrolling] = useState(false);
  const started = useRef(false);

  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const isEnrollment = Boolean(mfaChallenge?.enrollmentRequired);

  useEffect(() => {
    if (!mfaChallenge || !isEnrollment || started.current) return;
    started.current = true;
    setEnrolling(true);
    setEnrollError(null);
    api
      .mfaEnroll(mfaChallenge.challengeToken)
      .then((result) => setEnrollment(result))
      .catch((err) => {
        if (err instanceof ApiError) {
          setEnrollError(
            err.code === "INVALID_CHALLENGE"
              ? "This verification session has expired. Login again."
              : err.message,
          );
        } else {
          setEnrollError("MFA enrolment could not be started. Login again.");
        }
      })
      .finally(() => setEnrolling(false));
  }, [mfaChallenge, isEnrollment]);

  async function handleEnrollConfirm(event: FormEvent) {
    event.preventDefault();
    if (!mfaChallenge || submitting) return;
    setError(null);
    setErrors({});
    setSubmitting(true);
    try {
      const result = await api.mfaEnrollConfirm(mfaChallenge.challengeToken, code);
      setRecoveryCodes(result.recovery_codes ?? []);
      completeMfa(result);
    } catch (err) {
      setCode("");
      if (err instanceof ApiError) {
        setErrors(fieldErrors(err));
        setError(err.message);
      } else {
        setError("Verification failed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(event: FormEvent) {
    event.preventDefault();
    if (!mfaChallenge || submitting) return;
    setError(null);
    setErrors({});
    setSubmitting(true);
    try {
      const result = useRecovery
        ? await api.mfaVerifyRecovery(mfaChallenge.challengeToken, recoveryCode)
        : await api.mfaVerify(mfaChallenge.challengeToken, code);
      completeMfa(result);
      navigate(result.session?.is_administrator ? "/admin" : "/", { replace: true });
    } catch (err) {
      setCode("");
      setRecoveryCode("");
      if (err instanceof ApiError) {
        setErrors(fieldErrors(err));
        setError(err.message);
      } else {
        setError("Verification failed. Try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  // Recovery codes are shown after confirm_mfa_enrollment completes, which also
  // clears the in-memory challenge. Render them before the missing-challenge state.
  if (recoveryCodes && recoveryCodes.length > 0) {
    return (
      <AuthLayout title="Save your recovery codes." intro="Administrator accounts need a second factor. These single-use codes are shown only once.">
        <div className="form-panel">
          <p className="eyebrow success-text">MFA enrolled</p>
          <h2>Recovery codes</h2>
          <p className="muted">Store these codes somewhere safe. Each code works once if you lose your authenticator device.</p>
          <ul className="code-list" aria-label="MFA recovery codes">
            {recoveryCodes.map((item) => (
              <li key={item}>
                <code>{item}</code>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="button button-full"
            onClick={() => navigate(session?.is_administrator ? "/admin" : "/", { replace: true })}
          >
            I have saved these codes
          </button>
        </div>
      </AuthLayout>
    );
  }

  if (!mfaChallenge) {
    return (
      <AuthLayout title="Verification required." intro="Start again from the login page to receive a fresh verification challenge.">
        <div className="form-panel">
          <h2>No verification in progress</h2>
          <p className="muted">Your verification challenge is kept only in memory. If you refreshed the page, login again.</p>
          <Link className="button" to="/login" onClick={clearMfaChallenge}>
            Back to login
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (isEnrollment) {
    return (
      <AuthLayout
        title="Set up multi-factor authentication."
        intro="Every administrator account must confirm a TOTP authenticator before any administrative access is granted."
      >
        <form className="form-panel" onSubmit={handleEnrollConfirm}>
          <div className="form-head">
            <p className="eyebrow">Administrator security</p>
            <h2>Enrol authenticator</h2>
            <p className="muted">Signing in as {mfaChallenge.email}</p>
          </div>

          {enrolling && <div className="alert" role="status">Generating your TOTP secret…</div>}
          {enrollError && (
            <div className="alert alert-error" role="alert">
              {enrollError}{" "}
              <Link to="/login" onClick={clearMfaChallenge}>
                Login again
              </Link>
            </div>
          )}

          {enrollment && (
            <>
              <div className="enroll-grid">
                <img
                  className="qr"
                  alt="QR code for authenticator app enrolment"
                  src={`data:image/svg+xml;utf8,${encodeURIComponent(enrollment.qr_svg)}`}
                />
                <div>
                  <p className="muted">Scan the QR code with your authenticator app, or enter this key manually:</p>
                  <code className="secret">{enrollment.secret}</code>
                </div>
              </div>
              <div className="field">
                <label htmlFor="enroll_code">6-digit code from your authenticator</label>
                <input
                  id="enroll_code"
                  name="code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]*"
                  required
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  aria-invalid={Boolean(errors.code)}
                />
                <FieldError messages={errors.code} />
              </div>
            </>
          )}

          {error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {errors.code && <FieldError messages={errors.code} />}

          <button className="button button-full" type="submit" disabled={!enrollment || submitting}>
            {submitting ? "Confirming…" : "Confirm and continue"}
          </button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Two-step verification."
      intro="Administrator accounts require a TOTP code from your authenticator app before a privileged session is created."
    >
      <form className="form-panel" onSubmit={handleVerify}>
        <div className="form-head">
          <p className="eyebrow">Administrator security</p>
          <h2>Verify your identity</h2>
          <p className="muted">Signing in as {mfaChallenge.email}</p>
        </div>

        {useRecovery ? (
          <div className="field">
            <label htmlFor="recovery_code">Recovery code</label>
            <input
              id="recovery_code"
              name="recovery_code"
              autoComplete="off"
              required
              value={recoveryCode}
              onChange={(e) => setRecoveryCode(e.target.value)}
              aria-invalid={Boolean(errors.recovery_code)}
            />
            <FieldError messages={errors.recovery_code} />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="mfa_code">6-digit authenticator code</label>
            <input
              id="mfa_code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]*"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={Boolean(errors.code)}
            />
            <FieldError messages={errors.code} />
          </div>
        )}

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <button className="button button-full" type="submit" disabled={submitting}>
                      {submitting ? "Verifying…" : "Verify and login"}
        </button>

        <div className="form-foot">
          <button type="button" className="link-button" onClick={() => { setUseRecovery((v) => !v); setError(null); }}>
            {useRecovery ? "Use an authenticator code instead" : "Use a recovery code instead"}
          </button>
          <Link to="/login" onClick={clearMfaChallenge}>
            Login again
          </Link>
        </div>
      </form>
    </AuthLayout>
  );
}
