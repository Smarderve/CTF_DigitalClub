import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { ChallengeItem, DashboardData } from "../api/types";
import AppShell from "../components/AppShell";
import {
  difficultyLabels,
  errorMessage,
  eventStateLabels,
  formatDateTime,
  formatEventDate,
  formatEventTimeRange,
  formatMessageTimestamps,
  labelFor,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../format";

function Countdown({ target }: { target: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const remaining = Math.max(0, new Date(target).getTime() - now);
  if (remaining <= 0) return null;
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor((remaining % 86400000) / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  return (
    <div className="countdown" role="timer" aria-label="Time until the competition starts">
      {[
        [days, "days"],
        [hours, "hours"],
        [minutes, "minutes"],
        [seconds, "seconds"],
      ].map(([value, label]) => (
        <span key={label} className="countdown-unit">
          <strong>{String(value).padStart(2, "0")}</strong>
          <small>{label}</small>
        </span>
      ))}
    </div>
  );
}

function ChallengeList({ items }: { items: ChallengeItem[] }) {
  return (
    <div className="ctf-rule-list">
      {items.map((item) => (
        <div key={item.id} className="ctf-rule-row">
          <div className="ctf-rule-main">
            <strong>{item.title}</strong>
            <small>
              {item.category} · {labelFor(difficultyLabels, item.difficulty)} · {item.current_points ?? 0} pts
            </small>
          </div>
          {item.solved ? <span className="ctf-solved">Solved</span> : null}
        </div>
      ))}
    </div>
  );
}

function Announcements({ data }: { data: DashboardData }) {
  const official = data.official_announcements ?? [];
  if (official.length > 0) {
    return (
      <div className="ctf-rule-list">
        {official.map((item) => (
          <article key={item.id} className="ctf-rule-row ctf-announcement-row">
            <div className="ctf-rule-main">
              <strong>{item.title}</strong>
              <p>{formatMessageTimestamps(item.body)}</p>
              <small>{item.published_at ? formatDateTime(item.published_at) : "Published"}</small>
            </div>
          </article>
        ))}
      </div>
    );
  }
  if (data.announcements.length === 0) {
    return <p className="ctf-muted ctf-card-copy">No announcements yet.</p>;
  }
  return (
    <div className="ctf-rule-list">
      {data.announcements.map((item) => (
        <article key={item.id} className="ctf-rule-row ctf-announcement-row">
          <div className="ctf-rule-main">
            <strong>{item.title}</strong>
            <p>{formatMessageTimestamps(item.message)}</p>
            <small>{formatDateTime(item.created_at)}</small>
          </div>
        </article>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getDashboard());
    } catch (err) {
      setError(errorMessage(err, "Your dashboard could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <AppShell>
        <div className="ctf-card" role="status">
          <div className="ctf-card-body">
            <p className="ctf-muted">Loading dashboard…</p>
          </div>
        </div>
      </AppShell>
    );
  }

  if (error && !data) {
    return (
      <AppShell>
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h1>Dashboard unavailable</h1>
            <p className="ctf-muted">{error}</p>
            <button type="button" className="button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  if (!data) return null;
  const role = data.role === "GUEST" ? "Attendee" : "Competitor";
  const registration = data.registration;
  const event = data.event;
  const workspaceLink = event ? `/events/${event.slug}/workspace` : "/competition";
  const displayName = data.full_name || data.first_name || data.username;
  const frozen = Boolean(data.leaderboard.frozen);
  const started = data.competition_status === "ACTIVE" || data.competition_status === "COMPLETED";
  const performance = started && !frozen ? data.performance : null;
  const challenges = data.challenges;
  const challengeItems = challenges?.items ?? [];

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>Welcome back, {displayName}</h1>
      </header>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <section className="ctf-card ctf-overview-card" aria-labelledby="competition-overview-heading">
        <div className="ctf-card-head">
          <div>
            <h2 id="competition-overview-heading">{event?.name ?? "Competition overview"}</h2>
            {event ? (
              <p>
                {formatEventDate(event.starts_at, event.timezone)}
                {event.starts_at ? ` · ${formatEventTimeRange(event.starts_at, event.ends_at, event.timezone)}` : ""}
              </p>
            ) : (
              <p>No competition is published yet.</p>
            )}
          </div>
          {event ? (
            <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
          ) : null}
        </div>

        <div className="ctf-card-body">
          <dl className="ctf-facts">
            <div>
              <dt>Application</dt>
              <dd>
                {registration ? (
                  <span className={statusClass(registration.status)}>
                    {registrationStatusLabels[registration.status] ?? registration.status}
                  </span>
                ) : (
                  "Not registered"
                )}
              </dd>
            </div>
            <div>
              <dt>Participation</dt>
              <dd>{registration ? role : "—"}</dd>
            </div>
            <div>
              <dt>Verification</dt>
              <dd>
                {registration
                  ? verificationStatusLabels[registration.verification_status] ?? registration.verification_status
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>Competition status</dt>
              <dd>
                {data.competition_status === "UPCOMING"
                  ? "Upcoming"
                  : data.competition_status === "ACTIVE"
                    ? "Active"
                    : data.competition_status === "COMPLETED"
                      ? "Completed"
                      : "Not started"}
              </dd>
            </div>
          </dl>

          {data.role === "CHALLENGER" && data.countdown_target ? <Countdown target={data.countdown_target} /> : null}

          <div className="ctf-overview-actions">
            {event ? (
              <Link className="button" to={workspaceLink}>
                {data.approved ? "Open workspace" : "View workspace"}
              </Link>
            ) : null}
            {registration ? (
              <Link className="button button-secondary" to="/applications">
                Application details
              </Link>
            ) : (
              <Link className="button button-secondary" to="/register">
                Register
              </Link>
            )}
          </div>
        </div>
      </section>

      {frozen && started ? (
        <div className="ctf-home-note" role="status">
          The live scoreboard is frozen. Standings appear after the organisers publish the results.
        </div>
      ) : null}

      <div className="ctf-dash-grid">
        <div className="ctf-dash-col">
          {performance ? (
            <section className="ctf-card" aria-labelledby="dashboard-performance-heading">
              <div className="ctf-card-head">
                <h2 id="dashboard-performance-heading">Your performance</h2>
                <Link to="/leaderboard">View leaderboard</Link>
              </div>
              <div className="ctf-card-body">
                <dl className="ctf-performance">
                  <div>
                    <dt>Position</dt>
                    <dd>
                      {data.my_standing
                        ? `#${data.my_standing.rank}`
                        : data.hidden_from_standings
                          ? "Hidden"
                          : "Not listed"}
                    </dd>
                  </div>
                  <div>
                    <dt>Score</dt>
                    <dd>{performance.score} pts</dd>
                  </div>
                  <div>
                    <dt>Challenges solved</dt>
                    <dd>
                      {performance.solved}
                      {performance.released > 0 ? ` / ${performance.released}` : ""}
                    </dd>
                  </div>
                </dl>
                {data.hidden_from_standings ? (
                  <p className="ctf-muted ctf-performance-note">
                    You are hidden from public standings. <Link to="/settings">Change in Settings</Link>.
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="ctf-card" aria-labelledby="dashboard-announcements-heading">
            <div className="ctf-card-head">
              <h2 id="dashboard-announcements-heading">Announcements</h2>
              <Link to="/notifications">All notifications</Link>
            </div>
            <Announcements data={data} />
          </section>
        </div>

        <div className="ctf-dash-col">
          <section className="ctf-card" aria-labelledby="dashboard-challenges-heading">
            <div className="ctf-card-head">
              <h2 id="dashboard-challenges-heading">Challenges</h2>
              <Link to="/competition">{data.role === "GUEST" ? "View challenges" : "Open challenges"}</Link>
            </div>
            {data.role === "CHALLENGER" ? (
              challenges?.available && challengeItems.length > 0 ? (
                <ChallengeList items={challengeItems.slice(0, 5)} />
              ) : (
                <div className="ctf-card-body">
                  <p className="ctf-muted">
                    {challenges?.available
                      ? "No challenges are released yet."
                      : challenges?.message || "Challenges open when the competition begins."}
                  </p>
                </div>
              )
            ) : (
              <div className="ctf-card-body">
                <p className="ctf-muted">
                  {data.approved
                    ? data.competition_active
                      ? "Follow the released challenge lineup from the Challenges page."
                      : "Challenges will be released when the competition begins."
                    : "Challenge metadata becomes available after your registration is approved."}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
