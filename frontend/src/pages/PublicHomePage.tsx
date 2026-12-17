import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { EventPublic, University } from "../api/types";
import { PageShell, TopBar } from "../components/Layout";
import { errorMessage, eventStateLabels, formatDateTime, statusClass } from "../format";

export default function PublicHomePage() {
  const [events, setEvents] = useState<EventPublic[]>([]);
  const [universities, setUniversities] = useState<University[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.getEvents(), api.getUniversities()])
      .then(([eventData, universityData]) => {
        if (cancelled) return;
        setEvents(eventData.results);
        setUniversities(universityData.results);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, "Competition information could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const current = events[0] ?? null;

  return (
    <>
      <TopBar />
      <PageShell>
        <section className="landing-head">
          <p className="eyebrow">KIUT Digital Club</p>
          <h1>KIUT Cyber CTF</h1>
          <p className="lead">
            An individual Capture The Flag competition for university students. Register with your university, get
            verified, solve security challenges and follow the live standings.
          </p>
          <div className="actions" style={{ marginTop: 16 }}>
            <Link className="button" to="/register">
              Create an account
            </Link>
            <Link className="button button-secondary" to="/login">
              Sign in
            </Link>
          </div>
        </section>

        {loading && (
          <div className="section-block" role="status">
            <p className="muted">Loading competition information…</p>
          </div>
        )}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {!loading && !error && (
          <>
            <section aria-labelledby="current-event-heading">
              <div className="section-head">
                <h2 id="current-event-heading">Competition</h2>
              </div>
              {current ? (
                <article className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>{current.name}</h3>
                      <p className="muted">
                        {formatDateTime(current.starts_at)} – {formatDateTime(current.ends_at)}
                      </p>
                    </div>
                    <span className={statusClass(current.state)}>
                      {eventStateLabels[current.state] ?? current.state}
                    </span>
                  </div>
                  {current.description && <p className="prose">{current.description}</p>}
                  <dl className="details details-compact" style={{ marginTop: 16 }}>
                    <div>
                      <dt>Registration opens</dt>
                      <dd>{formatDateTime(current.registration_opens_at)}</dd>
                    </div>
                    <div>
                      <dt>Registration closes</dt>
                      <dd>{formatDateTime(current.registration_closes_at)}</dd>
                    </div>
                    <div>
                      <dt>Registration</dt>
                      <dd>{current.registration_open ? "Open now" : current.registration_message || "Closed"}</dd>
                    </div>
                  </dl>
                  {current.rules_text && (
                    <>
                      <p className="label-line">Rules</p>
                      <p className="prose">{current.rules_text}</p>
                    </>
                  )}
                </article>
              ) : (
                <div className="empty-state">No event is published yet. Check back soon.</div>
              )}
            </section>

            <section className="section-block" aria-labelledby="institutions-heading">
              <div className="section-head">
                <h2 id="institutions-heading">Participating institutions</h2>
              </div>
              {universities.length === 0 ? (
                <p className="muted">Institutions will be listed when registration opens.</p>
              ) : (
                <ul className="plain-list">
                  {universities.map((university) => (
                    <li key={university.id}>
                      {university.name} ({university.short_name})
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </PageShell>
    </>
  );
}
