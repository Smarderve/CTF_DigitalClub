import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, fieldErrors } from "../api/client";
import type { EventAvailability, EventPublic, ParticipantRegistration } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { FieldError, PageShell, TopBar } from "../components/Layout";
import {
  audienceLabels,
  errorMessage,
  eventStateLabels,
  formatDateTime,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../format";

export default function EventDetailPage() {
  const { slug = "" } = useParams();
  const { session } = useAuth();
  const [event, setEvent] = useState<EventPublic | null>(null);
  const [availability, setAvailability] = useState<EventAvailability | null>(null);
  const [mine, setMine] = useState<ParticipantRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionErrors, setActionErrors] = useState<Record<string, string[]>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const publicEvent = await api.getEvent(slug);
      setEvent(publicEvent);
      if (session) {
        const [availabilityData, registrations] = await Promise.all([
          api.getEventAvailability(slug),
          api.getMyRegistrations(),
        ]);
        setAvailability(availabilityData);
        setMine(registrations.results.filter((item) => item.event.slug === slug));
      }
    } catch (err) {
      setError(errorMessage(err, "The event could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [slug, session]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleApply(event: FormEvent) {
    event.preventDefault();
    setApplying(true);
    setActionError(null);
    setActionErrors({});
    setNotice(null);
    try {
      await api.applyToEvent(slug);
      setNotice("Application submitted. Your place is reserved while the organisers review it.");
      await load();
    } catch (err) {
      setActionErrors(fieldErrors(err));
      setActionError(errorMessage(err, "The application could not be submitted."));
    } finally {
      setApplying(false);
    }
  }

  async function handleCancel(registrationId: number) {
    setCancellingId(registrationId);
    setActionError(null);
    setNotice(null);
    try {
      await api.cancelRegistration(registrationId, cancelReason);
      setCancelReason("");
      setNotice("Application cancelled.");
      await load();
    } catch (err) {
      setActionError(errorMessage(err, "The application could not be cancelled."));
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
        <Link to="/events">Events</Link>
        <Link to="/applications">My applications</Link>
        <Link to="/notifications">Notifications</Link>
        {session?.is_administrator && <Link to="/admin">Admin</Link>}
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        {loading && (
          <div className="section-block" role="status">
            <p className="muted">Loading event…</p>
          </div>
        )}
        {!loading && error && (
          <div className="state-panel" role="alert">
            <p className="eyebrow error-text">Event unavailable</p>
            <h1>Event could not be loaded</h1>
            <p>{error}</p>
            <Link className="button button-secondary" to="/events">
              Back to events
            </Link>
          </div>
        )}
        {!loading && !error && event && (
          <>
            <section className="landing-head">
              <p className="eyebrow">
                <Link to="/events">Events</Link> / {event.slug}
              </p>
              <div className="title-row">
                <h1>{event.name}</h1>
                <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
              </div>
              <p className="lead">{event.registration_open ? "Registration is open now." : event.registration_message}</p>
            </section>

            {notice && (
              <div className="alert alert-success" role="status">
                {notice}
              </div>
            )}
            {actionError && (
              <div className="alert alert-error" role="alert">
                {actionError}
              </div>
            )}
            {actionErrors.non_field_errors && <FieldError messages={actionErrors.non_field_errors} />}

            <div className="landing-grid">
              <section className="section-block" aria-labelledby="event-info-heading">
                <div className="section-head">
                  <h2 id="event-info-heading">Event details</h2>
                </div>
                <dl className="details">
                  <div>
                    <dt>Registration opens</dt>
                    <dd>{formatDateTime(event.registration_opens_at)}</dd>
                  </div>
                  <div>
                    <dt>Registration closes</dt>
                    <dd>{formatDateTime(event.registration_closes_at)}</dd>
                  </div>
                  <div>
                    <dt>Event starts</dt>
                    <dd>{formatDateTime(event.starts_at)}</dd>
                  </div>
                  <div>
                    <dt>Event ends</dt>
                    <dd>{formatDateTime(event.ends_at)}</dd>
                  </div>
                  <div>
                    <dt>Event timezone</dt>
                    <dd>{event.timezone}</dd>
                  </div>
                </dl>
                {event.description && (
                  <>
                    <p className="label-line">Description</p>
                    <p className="prose">{event.description}</p>
                  </>
                )}
                {event.rules_text && (
                  <>
                    <p className="label-line">Rules</p>
                    <p className="prose">{event.rules_text}</p>
                  </>
                )}
              </section>

              <section className="section-block" aria-labelledby="apply-heading">
                <div className="section-head">
                  <h2 id="apply-heading">Apply</h2>
                </div>
                {availability ? (
                  <>
                    <dl className="details">
                      <div>
                        <dt>Your university</dt>
                        <dd>
                          {availability.university
                            ? `${availability.university.short_name} — ${availability.university.name}`
                            : "Not set"}
                        </dd>
                      </div>
                      <div>
                        <dt>Your category</dt>
                        <dd>{availability.audience ? audienceLabels[availability.audience] : "Not eligible"}</dd>
                      </div>
                      <div>
                        <dt>Competitor places</dt>
                        <dd>{availability.competitor_available ? "Available" : "Not available"}</dd>
                      </div>
                      <div>
                        <dt>Guest places</dt>
                        <dd>{availability.guest_available ? "Available" : "Not available"}</dd>
                      </div>
                    </dl>
                    <p className="muted">{availability.message}</p>
                    {session?.user.account_status !== "ACTIVE" && (
                      <p className="hint">
                        Your account is pending registration approval. You can follow your application status on your
                        dashboard. Applying again is available after approval.
                      </p>
                    )}
                    <form className="stack-form" onSubmit={handleApply}>
                      <button
                        className="button"
                        type="submit"
                        disabled={!availability.can_apply || applying || session?.user.account_status !== "ACTIVE"}
                      >
                        {applying ? "Submitting application…" : "Apply to this event"}
                      </button>
                      {availability.audience === "COMPETITOR" &&
                        !availability.competitor_available &&
                        availability.guest_available && (
                          <p className="hint">
                            Competitor places for your university are full. You can apply as a guest only with a guest
                            account.
                          </p>
                        )}
                    </form>
                  </>
                ) : (
                  <p className="muted">Sign in as a competitor or guest to check availability and apply.</p>
                )}
              </section>
            </div>

            <section className="section-block" aria-labelledby="event-applications-heading">
              <div className="section-head">
                <h2 id="event-applications-heading">Your applications for this event</h2>
              </div>
              {mine.length === 0 ? (
                <p className="muted">You have not applied to this event.</p>
              ) : (
                <div className="list-stack">
                  {mine.map((item) => (
                    <article key={item.id} className="panel">
                      <div className="panel-head">
                        <div>
                          <h3>Application #{item.id}</h3>
                          <p className="muted">
                            {audienceLabels[item.audience]} · {item.university.short_name}
                          </p>
                        </div>
                        <span className={statusClass(item.status)}>
                          {registrationStatusLabels[item.status] ?? item.status}
                        </span>
                      </div>
                      <dl className="details details-compact">
                        <div>
                          <dt>Submitted</dt>
                          <dd>{formatDateTime(item.submitted_at)}</dd>
                        </div>
                        <div>
                          <dt>Review deadline</dt>
                          <dd>{formatDateTime(item.review_deadline_at)}</dd>
                        </div>
                        <div>
                          <dt>Verification</dt>
                          <dd>{verificationStatusLabels[item.verification_status] ?? item.verification_status}</dd>
                        </div>
                        {item.status === "REJECTED" && item.decision_reason && (
                          <div>
                            <dt>Decision reason</dt>
                            <dd>{item.decision_reason}</dd>
                          </div>
                        )}
                      </dl>
                      {item.information_request && (
                        <div className="alert">
                          <strong>More information requested:</strong> {item.information_request.message}
                        </div>
                      )}
                      {item.can_cancel && (
                        <div className="cancel-row">
                          <div className="field">
                            <label htmlFor={`cancel-reason-${item.id}`}>Cancellation reason (optional)</label>
                            <input
                              id={`cancel-reason-${item.id}`}
                              value={cancelReason}
                              maxLength={500}
                              onChange={(e) => setCancelReason(e.target.value)}
                            />
                          </div>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            disabled={cancellingId === item.id}
                            onClick={() => void handleCancel(item.id)}
                          >
                            {cancellingId === item.id ? "Cancelling…" : "Cancel application"}
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
              <p className="hint">
                <Link to="/applications">View all your applications</Link>
              </p>
            </section>
          </>
        )}
      </PageShell>
    </>
  );
}
