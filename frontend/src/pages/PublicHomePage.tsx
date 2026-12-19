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
    title: "Create your account",
    body: "Add your college details, upload your student ID and choose Challenger or Guest.",
  },
  {
    number: "02",
    title: "Wait for approval",
    body: "The organisers verify your student ID. Your place stays reserved during review.",
  },
  {
    number: "03",
    title: "Enter the workspace",
    body: "Approved Challengers solve released challenges and submit flags. Guests follow public standings.",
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
            <h1>KIUT Cyber Competition</h1>
            <p className="lead lead-lg">
              An individual capture-the-flag competition for students from six participating institutions.
              Solve released challenges, submit flags and follow the scoreboard.
            </p>
            <div className="actions home-hero-actions">
              {current ? (
                <Link className="button" to={eventLink}>
                  Join Competition
                </Link>
              ) : (
                <button type="button" className="button" onClick={() => void load()} disabled={loading}>
                  {loading ? "Checking event…" : "Check again"}
                </button>
              )}
              <Link className="button button-secondary" to="/events">
                Browse competitions
              </Link>
            </div>
            <p className="home-hero-facts">Individual competition · Six institutions · 30 Challenger places</p>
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
                  <h2>{current.name}</h2>
                  <span className={statusClass(current.state)}>
                    {eventStateLabels[current.state] ?? current.state}
                  </span>
                </div>
                <p className="hero-card-date">{formatEventDate(current.starts_at, current.timezone)}</p>
                <dl className="hero-card-details">
                  <div>
                    <dt>Time</dt>
                    <dd>
                      {formatEventTimeRange(current.starts_at, current.ends_at, current.timezone)} · {current.timezone}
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
              </>
            )}
            {!loading && error && (
              <div className="hero-card-state hero-card-error" role="alert">
                <h2>Competition details could not be loaded</h2>
                <p>{error}</p>
                <button type="button" className="button button-secondary" onClick={() => void load()}>
                  Try again
                </button>
              </div>
            )}
            {!loading && !error && !current && (
              <div className="hero-card-state hero-card-error" role="status">
                <h2>No competition is published yet</h2>
                <p>The organisers are preparing the event. Check again shortly.</p>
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
                <h2 id="about-heading">About the competition</h2>
                <Link className="text-link" to={eventLink}>
                  Competition details
                </Link>
              </div>
              <div className="home-about-grid">
                <p className="prose prose-lg">
                  {current.description || "The organisers will publish the full description soon."}
                </p>
                <dl className="home-facts">
                  <div>
                    <dt>Date</dt>
                    <dd>{formatEventDate(current.starts_at, current.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Time</dt>
                    <dd>
                      {formatEventTimeRange(current.starts_at, current.ends_at, current.timezone)} · {current.timezone}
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
                <h2 id="steps-heading">How participation works</h2>
                {current.registration_open && (
                  <Link className="text-link" to={registerLink}>
                    Start registration
                  </Link>
                )}
              </div>
              <ol className="steps-grid">
                {steps.map((step) => (
                  <li key={step.number} className="step-card">
                    <span className="step-index">{step.number}</span>
                    <h3>{step.title}</h3>
                    <p>{step.body}</p>
                  </li>
                ))}
              </ol>
            </section>
          </>
        )}

        <section className="home-section" aria-labelledby="institutions-heading">
          <div className="section-intro">
            <h2 id="institutions-heading">Participating institutions</h2>
            <Link className="text-link" to="/events">
              All competitions
            </Link>
          </div>
          {universities.length === 0 ? (
            <p className="muted">Institutions will be listed when the competition is initialized.</p>
          ) : (
            <div className="institution-grid">
              {universities.map((university) => (
                <div key={university.id} className="institution-card">
                  <span className="institution-mark">{university.short_name}</span>
                  <div>
                    <h3>{university.name}</h3>
                    <p>5 Challenger places</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="home-cta" aria-labelledby="cta-heading">
          <div>
            <h2 id="cta-heading">Ready to compete?</h2>
            <p>Create your account, upload your college ID and choose Challenger or Guest.</p>
          </div>
          <div className="actions">
            <Link className="button" to={registerLink}>
              Register
            </Link>
            <Link className="button button-secondary" to="/login">
              Sign in
            </Link>
          </div>
        </section>
      </PageShell>
    </>
  );
}
