import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { EventPublic } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { PageShell, TopBar } from "../components/Layout";
import { errorMessage, eventStateLabels, formatDateTime, statusClass } from "../format";

export default function EventsPage() {
  const { session } = useAuth();
  const [events, setEvents] = useState<EventPublic[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getEvents()
      .then((data) => {
        if (!cancelled) setEvents(data.results);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, "Events could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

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
        <section className="landing-head">
          <p className="eyebrow">Events</p>
          <h1>Published events.</h1>
          <p className="lead">Open an event to check availability, apply, and follow the review status of your application.</p>
        </section>

        {loading && (
          <div className="section-block" role="status">
            <p className="muted">Loading events…</p>
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {!loading && !error && events.length === 0 && (
          <div className="section-block">
            <h2>No events are published</h2>
            <p className="muted">Check again later. Events appear here after an administrator publishes them.</p>
          </div>
        )}
        {!loading && !error && events.length > 0 && (
          <div className="list-stack">
            {events.map((event) => (
              <article key={event.id} className="panel">
                <div className="panel-head">
                  <div>
                    <h2>
                      <Link to={`/events/${event.slug}`}>{event.name}</Link>
                    </h2>
                    <p className="muted">
                      {formatDateTime(event.starts_at)} – {formatDateTime(event.ends_at)}
                    </p>
                  </div>
                  <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
                </div>
                {event.description && <p className="clamp">{event.description}</p>}
                <dl className="details details-compact">
                  <div>
                    <dt>Registration opens</dt>
                    <dd>{formatDateTime(event.registration_opens_at)}</dd>
                  </div>
                  <div>
                    <dt>Registration closes</dt>
                    <dd>{formatDateTime(event.registration_closes_at)}</dd>
                  </div>
                  <div>
                    <dt>Registration</dt>
                    <dd>{event.registration_open ? "Open now" : event.registration_message || "Not open"}</dd>
                  </div>
                </dl>
                <Link className="button button-secondary button-small" to={`/events/${event.slug}`}>
                  View event
                </Link>
              </article>
            ))}
          </div>
        )}
      </PageShell>
    </>
  );
}
