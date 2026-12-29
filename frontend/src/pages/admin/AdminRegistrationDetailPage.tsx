import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../../api/client";
import type { AdminRegistrationDetail } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { AccessDenied, FieldError } from "../../components/Layout";
import ParticipantAvatar from "../../components/ParticipantAvatar";
import {
  audienceLabels,
  errorMessage,
  formatBytes,
  formatDateTime,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../../format";

const reviewStatuses = ["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW"];

export default function AdminRegistrationDetailPage() {
  const { id } = useParams();
  const registrationId = Number(id);
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const canReview = permissions.has("registration.review");
  const canDecide = permissions.has("registration.decide");
  const canExtend = canReview || canDecide;

  const [registration, setRegistration] = useState<AdminRegistrationDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [verificationType, setVerificationType] = useState("IDENTITY");
  const [verificationOutcome, setVerificationOutcome] = useState("PASSED");
  const [verificationNotes, setVerificationNotes] = useState("");
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [verificationErrors, setVerificationErrors] = useState<Record<string, string[]>>({});
  const [savingVerification, setSavingVerification] = useState(false);

  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">("APPROVED");
  const [decisionReason, setDecisionReason] = useState("");
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [decisionErrors, setDecisionErrors] = useState<Record<string, string[]>>({});
  const [savingDecision, setSavingDecision] = useState(false);

  const [extensionReason, setExtensionReason] = useState("");
  const [extensionError, setExtensionError] = useState<string | null>(null);
  const [extensionErrors, setExtensionErrors] = useState<Record<string, string[]>>({});
  const [savingExtension, setSavingExtension] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRegistration(await api.getAdminRegistration(registrationId));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) setDenied(true);
      else setError(errorMessage(err, "The application could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [registrationId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleVerification(event: FormEvent) {
    event.preventDefault();
    setSavingVerification(true);
    setVerificationError(null);
    setVerificationErrors({});
    setNotice(null);
    try {
      const result = await api.submitVerification(registrationId, {
        verification_type: verificationType,
        outcome: verificationOutcome,
        notes: verificationNotes,
      });
      setRegistration(result.registration);
      setVerificationNotes("");
      setNotice("Verification outcome recorded.");
    } catch (err) {
      setVerificationErrors(fieldErrors(err));
      setVerificationError(errorMessage(err, "The verification outcome could not be recorded."));
    } finally {
      setSavingVerification(false);
    }
  }

  async function handleDecision(event: FormEvent) {
    event.preventDefault();
    setSavingDecision(true);
    setDecisionError(null);
    setDecisionErrors({});
    setNotice(null);
    try {
      const updated = await api.submitDecision(registrationId, { decision, reason: decisionReason });
      setRegistration(updated);
      setDecisionReason("");
      setNotice(decision === "APPROVED" ? "Application approved." : "Application rejected and the slot was released.");
    } catch (err) {
      setDecisionErrors(fieldErrors(err));
      setDecisionError(errorMessage(err, "The decision could not be recorded."));
    } finally {
      setSavingDecision(false);
    }
  }

  async function handleExtension(event: FormEvent) {
    event.preventDefault();
    setSavingExtension(true);
    setExtensionError(null);
    setExtensionErrors({});
    setNotice(null);
    try {
      const updated = await api.extendRegistration(registrationId, extensionReason);
      setRegistration(updated);
      setExtensionReason("");
      setNotice("Reservation extended by 48 hours.");
    } catch (err) {
      setExtensionErrors(fieldErrors(err));
      setExtensionError(errorMessage(err, "The reservation could not be extended."));
    } finally {
      setSavingExtension(false);
    }
  }

  const inReview = registration ? reviewStatuses.includes(registration.status) : false;

  return (
    <>
      <div className="admin-page">
        {denied ? (
          <AccessDenied message="Reviewing applications needs the registration.review permission." />
        ) : loading ? (
          <div className="section-block" role="status">
            <p className="muted">Loading application…</p>
          </div>
        ) : error ? (
          <div className="state-panel" role="alert">
            <p className="eyebrow error-text">Application unavailable</p>
            <h1>Application could not be loaded</h1>
            <p>{error}</p>
            <Link className="button button-secondary" to="/admin/registrations">
              Back to applications
            </Link>
          </div>
        ) : registration ? (
          <>
            <div className="section-head">
              <div>
                <p className="eyebrow">
                  <Link to="/admin/registrations">Applications</Link> / #{registration.id}
                </p>
                <div className="title-row">
                  <h1>{registration.applicant.full_name}</h1>
                  <span className={statusClass(registration.status)}>
                    {registrationStatusLabels[registration.status] ?? registration.status}
                  </span>
                </div>
              </div>
              <Link className="button button-secondary" to="/admin/registrations">
                Back to list
              </Link>
            </div>

            {notice && (
              <div className="alert alert-success" role="status">
                {notice}
              </div>
            )}

            <section className="section-block" aria-labelledby="application-details-heading">
              <div className="section-head">
                <h2 id="application-details-heading">Application details</h2>
              </div>
              <dl className="details">
                <div>
                  <dt>Applicant</dt>
                  <dd>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                      <ParticipantAvatar
                        name={registration.applicant.full_name || registration.applicant.username}
                        src={registration.applicant.avatar_url}
                        variant={registration.applicant.avatar_variant}
                        size="sm"
                      />
                      <span>
                        {registration.applicant.full_name} · @{registration.applicant.username} · {registration.applicant.email}
                        {registration.applicant.phone_number ? ` · ${registration.applicant.phone_number}` : ""}
                      </span>
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Event</dt>
                  <dd>
                    <Link to={`/admin/events/${registration.event.id}`}>{registration.event.name}</Link> ({registration.event.slug})
                  </dd>
                </div>
                <div>
                  <dt>University</dt>
                  <dd>
                    {registration.university.short_name} — {registration.university.name}
                    {registration.university.is_unlisted ? " (unlisted institution)" : ""}
                  </dd>
                </div>
                <div>
                  <dt>Participant category</dt>
                  <dd>{audienceLabels[registration.audience] ?? registration.audience}</dd>
                </div>
                <div>
                  <dt>Student ID / registration number</dt>
                  <dd>{registration.registration_number || "—"}</dd>
                </div>
                <div>
                  <dt>College ID document</dt>
                  <dd>
                    {registration.college_id_document ? (
                      <>
                        {registration.college_id_document.original_name} (
                        {formatBytes(registration.college_id_document.size)}) ·{" "}
                        <a href={registration.college_id_document.download_url} target="_blank" rel="noreferrer">
                          Open private document
                        </a>
                      </>
                    ) : (
                      "No document submitted"
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Submitted</dt>
                  <dd>{formatDateTime(registration.submitted_at)}</dd>
                </div>
                <div>
                  <dt>Review deadline</dt>
                  <dd>
                    {formatDateTime(registration.review_deadline_at)}
                    {registration.extension_granted_at && (
                      <>
                        {" "}
                        · extended once at {formatDateTime(registration.extension_granted_at)}
                        {registration.extended_by ? ` by ${registration.extended_by.full_name}` : ""}
                        {registration.extension_reason ? ` — ${registration.extension_reason}` : ""}
                      </>
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Verification</dt>
                  <dd>
                    {verificationStatusLabels[registration.verification_status] ?? registration.verification_status}
                    {registration.verified_at ? ` · ${formatDateTime(registration.verified_at)}` : ""}
                  </dd>
                </div>
                {registration.decision && (
                  <div>
                    <dt>Decision</dt>
                    <dd>
                      {registration.decision}
                      {registration.decided_by ? ` by ${registration.decided_by.full_name}` : ""}
                      {registration.decided_at ? ` at ${formatDateTime(registration.decided_at)}` : ""}
                      {registration.decision_reason ? ` — ${registration.decision_reason}` : ""}
                    </dd>
                  </div>
                )}
                {registration.information_request && (
                  <div>
                    <dt>Information requested</dt>
                    <dd>{registration.information_request.message}</dd>
                  </div>
                )}
                {registration.cancelled_at && (
                  <div>
                    <dt>Cancelled</dt>
                    <dd>
                      {formatDateTime(registration.cancelled_at)}
                      {registration.cancellation_reason ? ` — ${registration.cancellation_reason}` : ""}
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Capacity</dt>
                  <dd>
                    {registration.capacity_released
                      ? `Released${registration.released_at ? ` at ${formatDateTime(registration.released_at)}` : ""}${registration.release_reason ? ` (${registration.release_reason})` : ""}`
                      : registration.status === "CANCELLED"
                        ? "Not released (after event start)"
                        : "Slot held by this application"}
                  </dd>
                </div>
              </dl>
            </section>

            {canReview && inReview && (
              <section className="section-block" aria-labelledby="verification-heading">
                <div className="section-head">
                  <h2 id="verification-heading">Record verification</h2>
                </div>
                <form className="panel" onSubmit={handleVerification} noValidate>
                  {verificationError && (
                    <div className="alert alert-error" role="alert">
                      {verificationError}
                    </div>
                  )}
                  {verificationErrors.non_field_errors && <FieldError messages={verificationErrors.non_field_errors} />}
                  <div className="field-row">
                    <div className="field">
                      <label htmlFor="verification_type">Verification type</label>
                      <select
                        id="verification_type"
                        value={verificationType}
                        onChange={(e) => setVerificationType(e.target.value)}
                      >
                        <option value="IDENTITY">Identity</option>
                        <option value="DOCUMENT">Document</option>
                        <option value="UNIVERSITY_ENROLMENT">University enrolment</option>
                      </select>
                      <FieldError messages={verificationErrors.verification_type} />
                    </div>
                    <div className="field">
                      <label htmlFor="verification_outcome">Outcome</label>
                      <select
                        id="verification_outcome"
                        value={verificationOutcome}
                        onChange={(e) => setVerificationOutcome(e.target.value)}
                      >
                        <option value="PASSED">Passed</option>
                        <option value="FAILED">Failed</option>
                        <option value="MORE_INFORMATION_REQUESTED">More information requested</option>
                      </select>
                      <FieldError messages={verificationErrors.outcome} />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor="verification_notes">Internal notes</label>
                    <textarea
                      id="verification_notes"
                      rows={3}
                      maxLength={2000}
                      value={verificationNotes}
                      onChange={(e) => setVerificationNotes(e.target.value)}
                      aria-invalid={Boolean(verificationErrors.notes)}
                    />
                    <p className="hint">
                      Notes are visible to administrators only. A note is required when more information is requested; the
                      applicant sees the message on their application.
                    </p>
                    <FieldError messages={verificationErrors.notes} />
                  </div>
                  <button className="button" type="submit" disabled={savingVerification}>
                    {savingVerification ? "Recording…" : "Record verification outcome"}
                  </button>
                </form>
              </section>
            )}

            {canExtend && inReview && (
              <section className="section-block" aria-labelledby="extension-heading">
                <div className="section-head">
                  <h2 id="extension-heading">Reservation extension</h2>
                </div>
                {registration.extension_count >= 1 ? (
                  <p className="muted">This reservation already received its single 48-hour extension.</p>
                ) : (
                  <form className="panel" onSubmit={handleExtension} noValidate>
                    <p className="muted">
                      Grant one bounded 48-hour extension for exceptional verification delays. A reason is required and
                      recorded in the audit log.
                    </p>
                    {extensionError && (
                      <div className="alert alert-error" role="alert">
                        {extensionError}
                      </div>
                    )}
                    <div className="field">
                      <label htmlFor="extension_reason">Extension reason</label>
                      <input
                        id="extension_reason"
                        required
                        maxLength={500}
                        value={extensionReason}
                        onChange={(e) => setExtensionReason(e.target.value)}
                        aria-invalid={Boolean(extensionErrors.reason)}
                      />
                      <FieldError messages={extensionErrors.reason} />
                    </div>
                    <button className="button button-secondary" type="submit" disabled={savingExtension}>
                      {savingExtension ? "Extending…" : "Extend by 48 hours"}
                    </button>
                  </form>
                )}
              </section>
            )}

            {canDecide && inReview && (
              <section className="section-block" aria-labelledby="decision-heading">
                <div className="section-head">
                  <h2 id="decision-heading">Decision</h2>
                </div>
                <form className="panel" onSubmit={handleDecision} noValidate>
                  <p className="muted">Approval keeps the reserved place. Rejection releases it immediately and needs a reason.</p>
                  {decisionError && (
                    <div className="alert alert-error" role="alert">
                      {decisionError}
                    </div>
                  )}
                  {decisionErrors.non_field_errors && <FieldError messages={decisionErrors.non_field_errors} />}
                  <div className="field">
                    <label htmlFor="decision">Decision</label>
                    <select
                      id="decision"
                      value={decision}
                      onChange={(e) => setDecision(e.target.value as "APPROVED" | "REJECTED")}
                    >
                      <option value="APPROVED">Approve application</option>
                      <option value="REJECTED">Reject application</option>
                    </select>
                    <FieldError messages={decisionErrors.decision} />
                  </div>
                  <div className="field">
                    <label htmlFor="decision_reason">Reason {decision === "REJECTED" ? "(required)" : "(optional)"}</label>
                    <textarea
                      id="decision_reason"
                      rows={3}
                      maxLength={500}
                      value={decisionReason}
                      onChange={(e) => setDecisionReason(e.target.value)}
                      aria-invalid={Boolean(decisionErrors.reason)}
                    />
                    <FieldError messages={decisionErrors.reason} />
                  </div>
                  <button className="button" type="submit" disabled={savingDecision}>
                    {savingDecision ? "Saving decision…" : "Submit decision"}
                  </button>
                </form>
              </section>
            )}

            {!canReview && !canDecide && (
              <p className="hint">Your account can view this application but cannot verify or decide it.</p>
            )}

            <section className="section-block" aria-labelledby="history-heading">
              <div className="section-head">
                <h2 id="history-heading">Verification and status history</h2>
              </div>
              <p className="label-line">Verification records</p>
              {registration.verifications.length === 0 ? (
                <p className="muted">No verification outcomes recorded yet.</p>
              ) : (
                <div className="list-stack">
                  {registration.verifications.map((item) => (
                    <article key={item.id} className="panel panel-subtle">
                      <div className="panel-head">
                        <div>
                          <h3>
                            {item.verification_type} — {item.outcome}
                          </h3>
                          <p className="muted">
                            {formatDateTime(item.created_at)}
                            {item.verifier ? ` · ${item.verifier.full_name}` : ""}
                          </p>
                        </div>
                      </div>
                      {item.notes && <p className="prose">{item.notes}</p>}
                    </article>
                  ))}
                </div>
              )}
              <p className="label-line">Status transitions</p>
              {registration.transitions.length === 0 ? (
                <p className="muted">No transitions recorded.</p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Time</th>
                        <th>From</th>
                        <th>To</th>
                        <th>Actor</th>
                        <th>Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {registration.transitions.map((item) => (
                        <tr key={item.id}>
                          <td>{formatDateTime(item.created_at)}</td>
                          <td>{item.from_status || "—"}</td>
                          <td>{item.to_status}</td>
                          <td>{item.actor ? item.actor.full_name : "System"}</td>
                          <td>{item.reason || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        ) : null}
      </div>
    </>
  );
}
