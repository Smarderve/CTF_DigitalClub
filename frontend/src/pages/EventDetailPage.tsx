import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, fieldErrors } from "../api/client";
import type {
  EventAvailability,
  EventPublic,
  EventRegistrationOptions,
  ParticipantRegistration,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { FieldError, PageShell, TopBar } from "../components/Layout";
import {
  audienceLabels,
  errorMessage,
  eventStateLabels,
  formatDateTime,
  formatEventDate,
  formatEventTimeRange,
  registrationDeadlineLabel,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../format";

export default function EventDetailPage() {
  const { slug = "" } = useParams();
  const { session } = useAuth();
  const [event, setEvent] = useState<EventPublic | null>(null);
  const [options, setOptions] = useState<EventRegistrationOptions | null>(null);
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
      const [publicEvent, registrationOptions] = await Promise.all([
        api.getEvent(slug),
        api.getRegistrationOptions(slug),
      ]);
      setEvent(publicEvent);
      setOptions(registrationOptions);
      if (session) {
        const [availabilityData, registrations] = await Promise.all([
          api.getEventAvailability(slug),
          api.getMyRegistrations(),
        ]);
        setAvailability(availabilityData);
        setMine(registrations.results.filter((item) => item.event.slug === slug));
      } else {
        setAvailability(null);
        setMine([]);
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

  async function handleApply(formEvent: FormEvent) {
    formEvent.preventDefault();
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
      <TopBar />
      <PageShell>
        {loading && (
          <div className="section-block" role="status">
            <div className="inline-loading">
              <div className="spinner" aria-hidden="true" />
              <p className="muted">Loading event…</p>
            </div>
          </div>
        )}
        {!loading && error && (
          <section className="state-panel" role="alert">
            <p className="eyebrow error-text">Event unavailable</p>
            <h1>Event could not be loaded</h1>
            <p>{error}</p>
            <div className="actions">
              <button type="button" className="button" onClick={() => void load()}>
                Try again
              </button>
              <Link className="button button-secondary" to="/events">
                Back to events
              </Link>
            </div>
          </section>
        )}
        {!loading && !error && event && (
          <>
            <section className="event-detail-hero">
              <div className="event-detail-copy">
                <p className="eyebrow">
                  <Link to="/events">Events</Link> / {event.slug}
                </p>
                <div className="title-row">
                  <h1>{event.name}</h1>
                  <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
                </div>
                <p className="lead lead-lg">
                  {event.registration_open
                    ? "Registration is open now. Create your account, choose Challenger or Guest, and reserve your place."
                    : event.registration_message || "Registration is not open right now."}
                </p>
                <div className="event-detail-meta">
                  <span className="meta-chip">{formatEventDate(event.starts_at, event.timezone)}</span>
                  <span className="meta-chip">
                    {formatEventTimeRange(event.starts_at, event.ends_at, event.timezone)} · {event.timezone}
                  </span>
                  <span className="meta-chip">Individual competition</span>
                </div>
                <div className="actions">
                  {event.registration_open ? (
                    <Link className="button button-lg" to={`/register?event=${encodeURIComponent(event.slug)}`}>
                      Register for this event <span aria-hidden="true">→</span>
                    </Link>
                  ) : session ? (
                    <Link className="button button-lg" to="/events">
                      Back to events
                    </Link>
                  ) : (
                    <Link className="button button-lg" to="/login">
                      Sign in
                    </Link>
                  )}
                  {!session && (
                    <Link className="button button-secondary button-lg" to="/events">
                      Browse events
                    </Link>
                  )}
                </div>
              </div>
              <aside className="event-summary-card">
                <p className="eyebrow">At a glance</p>
                <dl>
                  <div>
                    <dt>Event date</dt>
                    <dd>{formatEventDate(event.starts_at, event.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Time</dt>
                    <dd>{formatEventTimeRange(event.starts_at, event.ends_at, event.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Timezone</dt>
                    <dd>{event.timezone}</dd>
                  </div>
                  <div>
                    <dt>Registration opens</dt>
                    <dd>{formatDateTime(event.registration_opens_at, event.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Registration closes</dt>
                    <dd>{registrationDeadlineLabel(event.registration_closes_at, event.timezone)}</dd>
                  </div>
                </dl>
              </aside>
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

            <div className="event-detail-grid">
              <section className="content-section" aria-labelledby="event-info-heading">
                <p className="eyebrow">The competition</p>
                <h2 id="event-info-heading">Event details</h2>
                {event.description ? (
                  <p className="prose prose-lg">{event.description}</p>
                ) : (
                  <p className="muted">The organisers will publish the full description soon.</p>
                )}
                {event.rules_text && (
                  <>
                    <h3 className="subheading">Rules</h3>
                    <p className="prose">{event.rules_text}</p>
                  </>
                )}
              </section>

              <section className="content-section" aria-labelledby="apply-heading">
                <p className="eyebrow">Take part</p>
                <h2 id="apply-heading">Apply</h2>
                {session && availability ? (
                  <>
                    <dl className="details details-compact">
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
                        <dt>Challenger places</dt>
                        <dd>{availability.competitor_available ? "Available" : "Not available"}</dd>
                      </div>
                      <div>
                        <dt>Guest places</dt>
                        <dd>{availability.guest_available ? "Available" : "Not available"}</dd>
                      </div>
                    </dl>
                    <p className="muted">{availability.message}</p>
                    {session.user.account_status !== "ACTIVE" && (
                      <p className="hint">
                        Your account is pending registration approval. Follow your application status on your dashboard.
                      </p>
                    )}
                    <form className="stack-form" onSubmit={handleApply}>
                      <button
                        className="button"
                        type="submit"
                        disabled={!availability.can_apply || applying || session.user.account_status !== "ACTIVE"}
                      >
                        {applying ? "Submitting application…" : "Apply to this event"}
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    <p className="muted">
                      Create an account to register. Choose your college, upload your student ID and select Challenger
                      or Guest.
                    </p>
                    {event.registration_open ? (
                      <Link className="button" to={`/register?event=${encodeURIComponent(event.slug)}`}>
                        Register for this event
                      </Link>
                    ) : (
                      <Link className="button button-secondary" to="/events">
                        View other events
                      </Link>
                    )}
                    <p className="hint">
                      Already registered? <Link to="/login">Sign in</Link>.
                    </p>
                  </>
                )}
              </section>
            </div>

            {options && options.universities.length > 0 && (
              <section className="content-section" aria-labelledby="institutions-heading">
                <div className="section-intro">
                  <div>
                    <p className="eyebrow">Institutions and places</p>
                    <h2 id="institutions-heading">Participating institutions</h2>
                  </div>
                  <p className="muted">Remaining places update as applications reserve slots.</p>
                </div>
                <div className="institution-grid">
                  {options.universities.map((item) => (
                    <article key={item.university.id} className="institution-card institution-card-places">
                      <span className="institution-mark">{item.university.short_name}</span>
                      <h3>{item.university.name}</h3>
                      <dl className="place-list">
                        <div>
                          <dt>Challenger</dt>
                          <dd>
                            {item.challenger.unlimited
                              ? "Unlimited"
                              : `${item.challenger.remaining ?? 0} remaining`}
                          </dd>
                        </div>
                        <div>
                          <dt>Guest</dt>
                          <dd>
                            {item.guest.unlimited ? "Unlimited" : `${item.guest.remaining ?? 0} remaining`}
                          </dd>
                        </div>
                      </dl>
                    </article>
                  ))}
                </div>
              </section>
            )}

            {session && (
              <section className="content-section" aria-labelledby="event-applications-heading">
                <div className="section-intro">
                  <div>
                    <p className="eyebrow">Your account</p>
                    <h2 id="event-applications-heading">Your applications for this event</h2>
                  </div>
                  <Link className="text-link" to="/applications">View all applications <span aria-hidden="true">→</span></Link>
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
              </section>
            )}
          </>
        )}
      </PageShell>
    </>
  );
}
