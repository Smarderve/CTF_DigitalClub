import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { EventPublic } from "../api/types";
import { PageShell, TopBar } from "../components/Layout";
import {
  errorMessage,
  eventStateLabels,
  formatDateTime,
  formatEventDate,
  formatEventTimeRange,
  registrationDeadlineLabel,
  statusClass,
} from "../format";

export default function EventsPage() {
  const [events, setEvents] = useState<EventPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getEvents();
      setEvents(data.results);
    } catch (err) {
      setError(errorMessage(err, "Events could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <TopBar />
      <PageShell>
        <section className="page-hero">
          <p className="eyebrow">Events</p>
          <h1>Published events.</h1>
          <p className="lead lead-lg">
            Open an event to check availability, apply, and follow the review status of your application.
          </p>
        </section>

        {loading && (
          <div className="section-block" role="status">
            <div className="inline-loading">
              <div className="spinner" aria-hidden="true" />
              <p className="muted">Loading events…</p>
            </div>
          </div>
        )}
        {error && (
          <div className="alert alert-error alert-retry" role="alert">
            <span>{error}</span>
            <button type="button" className="button button-secondary button-small" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}
        {!loading && !error && events.length === 0 && (
          <section className="empty-panel">
            <p className="eyebrow">No published events</p>
            <h2>The competition is not published yet</h2>
            <p className="muted">Check again later. Events appear here after an administrator publishes them.</p>
            <button type="button" className="button button-secondary" onClick={() => void load()}>
              Refresh
            </button>
          </section>
        )}
        {!loading && !error && events.length > 0 && (
          <div className="event-list">
            {events.map((event) => (
              <article key={event.id} className="event-card">
                <div className="event-card-date" aria-hidden="true">
                  <span>{event.starts_at ? new Intl.DateTimeFormat("en", { month: "short", timeZone: event.timezone }).format(new Date(event.starts_at)) : "—"}</span>
                  <strong>{event.starts_at ? new Intl.DateTimeFormat("en", { day: "2-digit", timeZone: event.timezone }).format(new Date(event.starts_at)) : "—"}</strong>
                </div>
                <div className="event-card-body">
                  <div className="event-card-head">
                    <div>
                      <h2>
                        <Link to={`/events/${event.slug}`}>{event.name}</Link>
                      </h2>
                      <p className="muted">
                        {formatEventDate(event.starts_at, event.timezone)} · {formatEventTimeRange(event.starts_at, event.ends_at, event.timezone)} {event.timezone}
                      </p>
                    </div>
                    <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
                  </div>
                  {event.description && <p className="event-card-description">{event.description}</p>}
                  <dl className="details details-compact event-card-details">
                    <div>
                      <dt>Registration opens</dt>
                      <dd>{formatDateTime(event.registration_opens_at, event.timezone)}</dd>
                    </div>
                    <div>
                      <dt>Registration closes</dt>
                      <dd>{registrationDeadlineLabel(event.registration_closes_at, event.timezone)}</dd>
                    </div>
                    <div>
                      <dt>Registration</dt>
                      <dd>{event.registration_open ? "Open now" : event.registration_message || "Not open"}</dd>
                    </div>
                  </dl>
                  <div className="actions">
                    <Link className="button" to={`/events/${event.slug}`}>
                      View event
                    </Link>
                    {event.registration_open && (
                      <Link className="button button-secondary" to={`/register?event=${encodeURIComponent(event.slug)}`}>
                        Register
                      </Link>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </PageShell>
    </>
  );
}
