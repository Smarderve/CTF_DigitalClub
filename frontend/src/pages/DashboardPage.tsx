import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import type { ChallengeItem, DashboardData, SubmissionHistoryItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { FieldError } from "../components/Layout";
import { validatePasswordClient } from "../passwordValidation";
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
  submissionResultLabels,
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

function LeaderboardList({ data }: { data: DashboardData }) {
  if (data.leaderboard.results.length === 0) {
    return <p className="ctf-muted">No approved participants are listed yet.</p>;
  }
  return (
    <div className="ctf-rank-list">
      {data.leaderboard.results.slice(0, 10).map((row) => (
        <div key={`${row.rank}-${row.username}`} className={`ctf-rank-row${row.username === data.username ? " is-me" : ""}`}>
          <span className="ctf-rank-number">{row.rank}</span>
          <span className="ctf-rank-person">
            <strong>@{row.username}</strong>
            <small>{row.university.short_name}</small>
          </span>
          <span className="ctf-rank-points">{row.points} pts</span>
        </div>
      ))}
    </div>
  );
}

function ChallengeList({ items }: { items: ChallengeItem[] }) {
  if (items.length === 0) return <p className="ctf-muted">No challenges are released yet.</p>;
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

function SolveHistory({ history }: { history: SubmissionHistoryItem[] }) {
  if (history.length === 0) return <p className="ctf-muted ctf-card-copy">No submissions yet.</p>;
  return (
    <div className="ctf-table-wrap">
      <table className="ctf-table">
        <thead>
          <tr>
            <th>Challenge</th>
            <th>Result</th>
            <th className="num">Points</th>
            <th>Time</th>
          </tr>
        </thead>
        <tbody>
          {history.map((item) => (
            <tr key={item.id}>
              <td>{item.challenge.title}</td>
              <td>
                <span className={statusClass(item.result)}>{labelFor(submissionResultLabels, item.result)}</span>
              </td>
              <td className="num">{item.points_awarded}</td>
              <td>{formatDateTime(item.created_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Announcements({ data }: { data: DashboardData }) {
  if (data.announcements.length === 0) return <p className="ctf-muted ctf-card-copy">No announcements yet.</p>;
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
  const { session } = useAuth();
  const { hash } = useLocation();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [savingPreference, setSavingPreference] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string[]>>({});
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);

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

  useEffect(() => {
    if (data && hash === "#account") {
      document.getElementById("account")?.scrollIntoView({ block: "start" });
    }
  }, [data, hash]);

  async function handlePreferenceChange(optOut: boolean) {
    setSavingPreference(true);
    setNotice(null);
    try {
      const result = await api.updatePreferences(optOut);
      setData((current) => (current ? { ...current, public_listing_opt_out: result.public_listing_opt_out } : current));
      setNotice(result.public_listing_opt_out ? "You are hidden from public listings." : "You are listed publicly by username and university.");
    } catch (err) {
      setError(errorMessage(err, "Your preference could not be saved."));
    } finally {
      setSavingPreference(false);
    }
  }

  async function handlePasswordChange(event: FormEvent) {
    event.preventDefault();
    setChangingPassword(true);
    setPasswordError(null);
    setPasswordErrors({});
    setPasswordNotice(null);
    const clientErrors = validatePasswordClient(newPassword);
    if (clientErrors.length > 0) {
      setPasswordError(clientErrors.join(" "));
      setChangingPassword(false);
      return;
    }
    if (newPassword !== newPasswordConfirm) {
      setPasswordError("The new passwords do not match.");
      setChangingPassword(false);
      return;
    }
    try {
      await api.changePassword(currentPassword, newPassword, newPasswordConfirm);
      setCurrentPassword("");
      setNewPassword("");
      setNewPasswordConfirm("");
      setPasswordNotice("Password changed.");
    } catch (err) {
      if (err instanceof ApiError) {
        setPasswordErrors(fieldErrors(err));
        setPasswordError(err.message);
      } else {
        setPasswordError("Password could not be changed. Try again.");
      }
    } finally {
      setChangingPassword(false);
    }
  }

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
  const displayName = data.first_name || data.username;

  return (
    <AppShell>
      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      <header className="ctf-page-head">
        <h1>Welcome back, {displayName}</h1>
      </header>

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

      <div className="ctf-dash-grid">
        <div className="ctf-dash-col">
          <section className="ctf-card" aria-labelledby="dashboard-announcements-heading">
            <div className="ctf-card-section">
              <div className="ctf-card-head ctf-card-head-inset">
                <h2 id="dashboard-announcements-heading">Announcements</h2>
                <Link to="/notifications">All notifications</Link>
              </div>
              <Announcements data={data} />
            </div>

            {data.role === "CHALLENGER" ? (
              <>
                <div className="ctf-card-section">
                  <div className="ctf-card-head ctf-card-head-inset">
                    <h2>Challenges</h2>
                    <Link to={`${workspaceLink}?tab=challenges`}>Open challenges</Link>
                  </div>
                  {data.challenges?.available && (data.challenges.items.length > 0) ? (
                    <ChallengeList items={data.challenges.items} />
                  ) : (
                    <p className="ctf-muted ctf-card-copy">
                      {data.challenges?.available ? "No challenges are released yet." : data.challenges?.message || "Challenges are released when the competition begins."}
                    </p>
                  )}
                </div>

                <div className="ctf-card-section">
                  <div className="ctf-card-head ctf-card-head-inset">
                    <h2>Submission history</h2>
                  </div>
                  <SolveHistory history={data.solve_history ?? []} />
                </div>
              </>
            ) : null}
          </section>
        </div>

        <div className="ctf-dash-col">
          <section className="ctf-card" aria-labelledby="dashboard-scoreboard-heading">
            <div className="ctf-card-head">
              <div>
                <h2 id="dashboard-scoreboard-heading">Scoreboard</h2>
                {data.leaderboard.results.length > 0 ? (
                  <p>{data.leaderboard.count} listed participant{data.leaderboard.count === 1 ? "" : "s"}</p>
                ) : null}
              </div>
              {event ? <Link to={`${workspaceLink}?tab=scoreboard`}>Full scoreboard</Link> : null}
            </div>
            <div className="ctf-card-body">
              <LeaderboardList data={data} />
            </div>
          </section>
        </div>
      </div>

      <div className="ctf-dash-grid ctf-account-grid" id="account">
        <div className="ctf-dash-col">
          <section className="ctf-card" aria-labelledby="dashboard-account-heading">
            <div className="ctf-card-head">
              <h2 id="dashboard-account-heading">Account</h2>
            </div>
            <div className="ctf-card-body">
              <dl className="ctf-details">
                <div>
                  <dt>Username</dt>
                  <dd>@{data.username}</dd>
                </div>
                <div>
                  <dt>Full name</dt>
                  <dd>{data.full_name}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{data.email || session?.user.email || "Not set"}</dd>
                </div>
                <div>
                  <dt>Phone number</dt>
                  <dd>{data.phone_number || session?.user.phone_number || "Not set"}</dd>
                </div>
                <div>
                  <dt>University</dt>
                  <dd>
                    {data.university
                      ? `${data.university.short_name} — ${data.university.name}${data.university.is_unlisted ? " (unlisted institution)" : ""}`
                      : "Not set"}
                  </dd>
                </div>
                <div>
                  <dt>Account status</dt>
                  <dd>{data.account_status === "ACTIVE" ? "Active" : "Pending verification"}</dd>
                </div>
              </dl>
              <label className="ctf-check-row">
                <input
                  type="checkbox"
                  checked={data.public_listing_opt_out}
                  disabled={savingPreference}
                  onChange={(e) => void handlePreferenceChange(e.target.checked)}
                />
                <span>Hide me from public listings and public competition activity</span>
              </label>
            </div>
          </section>
        </div>

        <div className="ctf-dash-col">
          <section className="ctf-card" aria-labelledby="dashboard-password-heading">
            <div className="ctf-card-head">
              <h2 id="dashboard-password-heading">Change password</h2>
            </div>
            <div className="ctf-card-body">
              <form className="stack-form" onSubmit={handlePasswordChange} noValidate>
                {passwordNotice && (
                  <div className="alert alert-success" role="status">
                    {passwordNotice}
                  </div>
                )}
                {passwordError && (
                  <div className="alert alert-error" role="alert">
                    {passwordError}
                  </div>
                )}
                <div className="field">
                  <label htmlFor="dashboard_current_password">Current password</label>
                  <input
                    id="dashboard_current_password"
                    type="password"
                    autoComplete="current-password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                  <FieldError messages={passwordErrors.current_password} />
                </div>
                <div className="field">
                  <label htmlFor="dashboard_new_password">New password</label>
                  <input
                    id="dashboard_new_password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <FieldError messages={passwordErrors.new_password} />
                </div>
                <div className="field">
                  <label htmlFor="dashboard_confirm_password">Confirm new password</label>
                  <input
                    id="dashboard_confirm_password"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={newPasswordConfirm}
                    onChange={(e) => setNewPasswordConfirm(e.target.value)}
                  />
                  <FieldError messages={passwordErrors.new_password_confirm} />
                </div>
                <button className="button" type="submit" disabled={changingPassword}>
                  {changingPassword ? "Changing password…" : "Change password"}
                </button>
              </form>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
