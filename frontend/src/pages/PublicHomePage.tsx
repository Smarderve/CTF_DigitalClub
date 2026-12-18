import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { EventPublic, University } from "../api/types";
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

const steps = [
  {
    number: "01",
    title: "Register as a student",
    body: "Create your account with your college details, upload your student ID and choose Challenger or Guest.",
  },
  {
    number: "02",
    title: "Get verified",
    body: "The organisers review your college ID privately. Your place stays reserved while the application is reviewed.",
  },
  {
    number: "03",
    title: "Compete and follow the action",
    body: "Approved Challengers can solve challenges and submit flags when the competition starts. Guests can follow the event.",
  },
];

export default function PublicHomePage() {
  const [events, setEvents] = useState<EventPublic[]>([]);
  const [universities, setUniversities] = useState<University[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [eventData, universityData] = await Promise.all([api.getEvents(), api.getUniversities()]);
      setEvents(eventData.results);
      setUniversities(universityData.results);
    } catch (err) {
      setError(errorMessage(err, "Competition information could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = events[0] ?? null;
  const eventLink = current ? `/events/${current.slug}` : "/events";
  const registerLink = current ? `/register?event=${encodeURIComponent(current.slug)}` : "/register";

  return (
    <>
      <TopBar />
      <PageShell>
        <section className="home-hero">
          <div className="home-hero-copy">
            <p className="eyebrow eyebrow-brand">KIUT Digital Club · Cybersecurity</p>
            <h1>
              KIUT <span className="text-accent">Cyber</span> Competition.
            </h1>
            <p className="lead lead-lg">
              A practical, individual cybersecurity competition for students from six participating
              institutions. Test your skills, represent your college and connect with the KIUT Digital Club community.
            </p>
            <div className="actions home-hero-actions">
              {current ? (
                current.registration_open ? (
                  <Link className="button button-lg" to={registerLink}>
                    Register now <span aria-hidden="true">→</span>
                  </Link>
                ) : (
                  <Link className="button button-lg" to={eventLink}>
                    View event details <span aria-hidden="true">→</span>
                  </Link>
                )
              ) : (
                <button type="button" className="button button-lg" onClick={() => void load()} disabled={loading}>
                  {loading ? "Checking event…" : "Check again"}
                </button>
              )}
              <Link className="button button-secondary button-lg" to={eventLink}>
                Explore the competition
              </Link>
            </div>
            <div className="home-hero-meta" aria-label="Competition facts">
              <span className="meta-chip">Individual competition</span>
              <span className="meta-chip">Six institutions</span>
              <span className="meta-chip">30 Challenger slots</span>
            </div>
          </div>

          <aside className="hero-event-card" aria-label="Competition summary">
            {loading && (
              <div className="hero-card-state" role="status">
                <div className="spinner" aria-hidden="true" />
                <p>Loading the competition…</p>
              </div>
            )}
            {!loading && current && (
              <>
                <div className="hero-card-top">
                  <p className="eyebrow">Competition</p>
                  <span className={statusClass(current.state)}>
                    {eventStateLabels[current.state] ?? current.state}
                  </span>
                </div>
                <h2>{current.name}</h2>
                <p className="hero-card-date">{formatEventDate(current.starts_at, current.timezone)}</p>
                <dl className="hero-card-details">
                  <div>
                    <dt>Time</dt>
                    <dd>
                      {formatEventTimeRange(current.starts_at, current.ends_at, current.timezone)}
                      <span className="hero-card-tz"> {current.timezone}</span>
                    </dd>
                  </div>
                  <div>
                    <dt>Format</dt>
                    <dd>Individual · Challenger or Guest</dd>
                  </div>
                  <div>
                    <dt>Registration</dt>
                    <dd>{current.registration_open ? "Open now" : current.registration_message || "Not open"}</dd>
                  </div>
                  <div>
                    <dt>Closes</dt>
                    <dd>{registrationDeadlineLabel(current.registration_closes_at, current.timezone)}</dd>
                  </div>
                </dl>
                <div className="hero-card-actions">
                  {current.registration_open && (
                    <Link className="button button-full" to={registerLink}>
                      Register for this event
                    </Link>
                  )}
                  <Link className="hero-card-link" to={eventLink}>
                    View full event details <span aria-hidden="true">→</span>
                  </Link>
                </div>
              </>
            )}
            {!loading && error && (
              <div className="hero-card-state hero-card-error" role="alert">
                <p className="eyebrow error-text">Service unavailable</p>
                <h2>Competition details could not be loaded</h2>
                <p>{error}</p>
                <button type="button" className="button button-secondary" onClick={() => void load()}>
                  Try again
                </button>
              </div>
            )}
            {!loading && !error && !current && (
              <div className="hero-card-state hero-card-error" role="status">
                <p className="eyebrow">Competition setup</p>
                <h2>No event is published yet</h2>
                <p>
                  The competition organisers are preparing the event. Check again shortly. Registration
                  will open here as soon as the event is available.
                </p>
                <button type="button" className="button button-secondary" onClick={() => void load()}>
                  Check again
                </button>
              </div>
            )}
          </aside>
        </section>

        {error && (
          <div className="alert alert-error alert-retry" role="alert">
            <span>{error}</span>
            <button type="button" className="button button-secondary button-small" onClick={() => void load()}>
              Try again
            </button>
          </div>
        )}

        {current && (
          <>
            <section className="home-section" aria-labelledby="about-heading">
              <div className="section-intro">
                <div>
                  <p className="eyebrow">About the event</p>
                  <h2 id="about-heading">A place to practise, not just study.</h2>
                </div>
                <Link className="text-link" to={eventLink}>
                  View competition details <span aria-hidden="true">→</span>
                </Link>
              </div>
              <div className="home-about-grid">
                <p className="prose prose-lg">{current.description || "More information about the competition will appear here."}</p>
                <dl className="home-facts">
                  <div>
                    <dt>Event date</dt>
                    <dd>{formatEventDate(current.starts_at, current.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Event time</dt>
                    <dd>
                      {formatEventTimeRange(current.starts_at, current.ends_at, current.timezone)}
                      {" · "}
                      {current.timezone}
                    </dd>
                  </div>
                  <div>
                    <dt>Registration opens</dt>
                    <dd>{formatDateTime(current.registration_opens_at, current.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Registration closes</dt>
                    <dd>{registrationDeadlineLabel(current.registration_closes_at, current.timezone)}</dd>
                  </div>
                </dl>
              </div>
            </section>

            <section className="home-section" aria-labelledby="steps-heading">
              <div className="section-intro">
                <div>
                  <p className="eyebrow">How it works</p>
                  <h2 id="steps-heading">Three steps from registration to competition day.</h2>
                </div>
                {current.registration_open && (
                  <Link className="text-link" to={registerLink}>
                    Start your registration <span aria-hidden="true">→</span>
                  </Link>
                )}
              </div>
              <div className="steps-grid">
                {steps.map((step) => (
                  <article key={step.number} className="step-card">
                    <span className="step-index">{step.number}</span>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </article>
                ))}
              </div>
            </section>
          </>
        )}

        <section className="home-section" aria-labelledby="institutions-heading">
          <div className="section-intro">
            <div>
              <p className="eyebrow">Participating institutions</p>
              <h2 id="institutions-heading">Six institutions. Thirty Challenger places.</h2>
            </div>
            <Link className="text-link" to="/events">
              Browse events <span aria-hidden="true">→</span>
            </Link>
          </div>
          {universities.length === 0 ? (
            <div className="empty-state">
              Institutions will be listed when the competition is initialized.
            </div>
          ) : (
            <div className="institution-grid">
              {universities.map((university) => (
                <article key={university.id} className="institution-card">
                  <span className="institution-mark">{university.short_name}</span>
                  <h3>{university.name}</h3>
                  <p>5 Challenger places</p>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="home-cta" aria-labelledby="cta-heading">
          <div>
            <p className="eyebrow">KIUT Cyber Competition 2027</p>
            <h2 id="cta-heading">There is a place here whether you are new to cybersecurity or already competing.</h2>
            <p>Create your account, upload your college ID and choose how you want to take part.</p>
          </div>
          <div className="actions">
            <Link className="button button-lg" to={registerLink}>
              Register for the competition
            </Link>
            <Link className="button button-secondary button-lg" to="/login">
              Sign in
            </Link>
          </div>
        </section>
      </PageShell>
    </>
  );
}
