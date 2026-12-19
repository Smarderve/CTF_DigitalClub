import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, fieldErrors } from "../api/client";
import type { ChallengeItem, DashboardData, SubmissionHistoryItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { FieldError, PageShell, TopBar } from "../components/Layout";
import OnboardingTour, { type TourStep } from "../components/OnboardingTour";
import { PASSWORD_HINT, validatePasswordClient } from "../passwordValidation";
import {
  difficultyLabels,
  errorMessage,
  eventStateLabels,
  formatDateTime,
  formatEventDate,
  labelFor,
  registrationStatusLabels,
  statusClass,
  submissionResultLabels,
  verificationStatusLabels,
} from "../format";

const challengerSteps: TourStep[] = [
  { target: "welcome", title: "Welcome to your Challenger dashboard", body: "This is your home for the competition. Check your registration status and get ready to play." },
  { target: "challenges", title: "Challenges", body: "Your available challenges appear here when the competition begins. Before the start, this area explains what is coming." },
  { target: "leaderboard", title: "Leaderboard", body: "Track the public standings. Usernames and universities are shown to protect participant privacy." },
  { target: "activity", title: "Activity", body: "Your solve history will appear here after you submit correct flags." },
  { target: "announcements", title: "Announcements", body: "Important updates from the organisers appear here and in Notifications." },
  { target: "ticket", title: "Competition ticket", body: "Your ticket becomes available after your registration is approved." },
  { target: "settings", title: "Account and privacy", body: "Review your profile, choose your public listing preference and change your password here." },
  { target: "help", title: "Help and onboarding", body: "Replay this tour or read quick help whenever you need it. You can use this guide at any time." },
];

const guestSteps: TourStep[] = [
  { target: "welcome", title: "Welcome to your Guest dashboard", body: "This is your spectator home. Follow the event without competing as a challenger." },
  { target: "event-info", title: "Event information", body: "Read the event description and rules here." },
  { target: "schedule", title: "Event schedule", body: "Check the registration window and competition dates in the event timezone." },
  { target: "leaderboard", title: "Public leaderboard", body: "Follow public standings by username and university." },
  { target: "announcements", title: "Public announcements", body: "Updates from the organisers appear here." },
  { target: "ticket", title: "Guest ticket", body: "Your guest ticket becomes available after your registration is approved." },
  { target: "help", title: "Help and support", body: "Replay this tour or read quick help whenever you need it." },
];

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

function LeaderboardTable({ data }: { data: DashboardData }) {
  if (data.leaderboard.results.length === 0) {
    return <p className="muted">No approved participants are listed yet.</p>;
  }
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Username</th>
            <th>University</th>
            <th>Points</th>
            <th>Solved</th>
          </tr>
        </thead>
        <tbody>
          {data.leaderboard.results.map((row) => (
            <tr key={`${row.rank}-${row.username}`}>
              <td>{row.rank}</td>
              <td>@{row.username}</td>
              <td>{row.university.short_name}</td>
              <td>{row.points}</td>
              <td>{row.solves}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompetitionsSection({ data }: { data: DashboardData }) {
  const competitions = data.competitions ?? [];
  return (
    <section className="section-block dashboard-competitions" aria-labelledby="dashboard-competitions-heading">
      <div className="section-head">
        <div>
          <h2 id="dashboard-competitions-heading">My competition</h2>
        </div>
      </div>
      {competitions.length === 0 ? (
        <div className="empty-state">
          You have not registered for the competition yet. Open the KIUT Digital Club Events page to register.
        </div>
      ) : (
        <div className="dashboard-competition-grid">
          {competitions.map((item) => (
            <article key={item.registration.id} className="panel dashboard-competition-card">
              <div className="panel-head">
                <div>
                  <h3>{item.event.name}</h3>
                  <p className="muted">{formatEventDate(item.event.starts_at, item.event.timezone)}</p>
                </div>
                <span className={statusClass(item.event.state)}>
                  {eventStateLabels[item.event.state] ?? item.event.state}
                </span>
              </div>
              <dl className="details details-compact">
                <div>
                  <dt>Application</dt>
                  <dd>
                    <span className={statusClass(item.registration.status)}>
                      {registrationStatusLabels[item.registration.status] ?? item.registration.status}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Participation</dt>
                  <dd>{item.registration.audience === "GUEST" ? "Attendee" : "Competitor"}</dd>
                </div>
                <div>
                  <dt>Workspace</dt>
                  <dd>{item.approved ? "Unlocked" : "Locked until approval"}</dd>
                </div>
              </dl>
              <div className="actions">
                <Link className="button button-secondary button-small" to={item.workspace_url}>
                  {item.approved ? "Open workspace" : "View status"}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function ChallengeProgress({ items }: { items: ChallengeItem[] }) {
  if (items.length === 0) return null;
  const solved = items.filter((item) => item.solved).length;
  return (
    <>
      <p className="muted">
        {solved} of {items.length} released challenge{items.length === 1 ? "" : "s"} solved.
      </p>
      <div className="challenge-list dashboard-challenge-list">
        {items.map((item) => (
          <div key={item.id} className="challenge-row dashboard-challenge-row">
            <strong>{item.title}</strong>
            <span className="challenge-meta">
              <span>{item.category}</span>
              <span>· {labelFor(difficultyLabels, item.difficulty)}</span>
              <span>· {item.current_points ?? 0} pts</span>
              {item.solved && <span className="badge badge-success">Solved</span>}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function SolveHistory({ history }: { history: SubmissionHistoryItem[] }) {
  if (history.length === 0) {
    return <p className="muted">No solves yet. Your submitted flags and solve history will appear here during play.</p>;
  }
  return (
    <div className="table-wrap">
      <table className="data-table">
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
  if (data.announcements.length === 0) {
    return <p className="muted">No announcements yet.</p>;
  }
  return (
    <div className="list-stack">
      {data.announcements.map((item) => (
        <article key={item.id} className="panel panel-subtle">
          <h3>{item.title}</h3>
          <p>{item.message}</p>
          <p className="hint">{formatDateTime(item.created_at)}</p>
        </article>
      ))}
    </div>
  );
}

export default function DashboardPage() {
  const { session } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showTour, setShowTour] = useState(false);
  const [tourBusy, setTourBusy] = useState(false);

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
      const result = await api.getDashboard();
      setData(result);
      if (!result.onboarding.completed) setShowTour(true);
    } catch (err) {
      setError(errorMessage(err, "Your dashboard could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function finishTour(mode: "complete" | "skip") {
    setTourBusy(true);
    try {
      await api.completeOnboarding();
      setData((current) =>
        current ? { ...current, onboarding: { ...current.onboarding, completed: true } } : current,
      );
    } catch {
      // The user can still finish the tour if the state save is temporarily unavailable.
    } finally {
      setTourBusy(false);
      setShowTour(false);
      if (mode === "skip") setNotice("Tour skipped. You can replay it from Help at any time.");
    }
  }

  async function replayTour() {
    try {
      await api.replayOnboarding();
      setShowTour(true);
    } catch (err) {
      setError(errorMessage(err, "The tour could not be started."));
    }
  }

  async function handlePreferenceChange(optOut: boolean) {
    setSavingPreference(true);
    setNotice(null);
    try {
      const result = await api.updatePreferences(optOut);
      setData((current) => (current ? { ...current, public_listing_opt_out: result.public_listing_opt_out } : current));
      setNotice(
        result.public_listing_opt_out
          ? "You are hidden from public listings. Your username remains your identity where you appear."
          : "You are listed publicly by username and university only.",
      );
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
      setPasswordNotice("Password changed. Other sessions for this account have been signed out.");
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
      <>
        <TopBar />
        <PageShell>
          <div className="section-block" role="status">
            <p className="muted">Loading your dashboard…</p>
          </div>
        </PageShell>
      </>
    );
  }

  if (error && !data) {
    return (
      <>
        <TopBar />
        <PageShell>
          <div className="state-panel" role="alert">
            <p className="eyebrow error-text">Dashboard unavailable</p>
            <h1>Dashboard could not be loaded</h1>
            <p>{error}</p>
            <button type="button" className="button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        </PageShell>
      </>
    );
  }

  if (!data) return null;
  const roleLabel = data.role === "GUEST" ? "Attendee" : "Competitor";
  const steps = data.role === "GUEST" ? guestSteps : challengerSteps;
  const registration = data.registration;
  const workspaceLink = data.event ? `/events/${data.event.slug}/workspace` : "/competition";
  const myStanding = data.leaderboard.results.find((row) => row.username === data.username) ?? null;

  return (
    <>
      <TopBar />
      <PageShell>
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

        <section className="landing-head dashboard-welcome" data-tour="welcome">
          <p className="eyebrow">{roleLabel} dashboard</p>
          <div className="title-row">
            <h1>Welcome, {data.username}!</h1>
            <span className={statusClass(data.competition_status)}>
              {data.competition_status === "UPCOMING"
                ? "Upcoming competition"
                : data.competition_status === "ACTIVE"
                  ? "Competition active"
                  : data.competition_status === "COMPLETED"
                    ? "Completed"
                    : "Not started"}
            </span>
          </div>
          <p className="lead">{data.dashboard_message}</p>
          {registration && (
            <p className="muted">
              Application #{registration.id} · {registrationStatusLabels[registration.status] ?? registration.status} ·
              Verification: {verificationStatusLabels[registration.verification_status] ?? registration.verification_status}
              {registration.review_deadline_at ? ` · Review deadline ${formatDateTime(registration.review_deadline_at)}` : ""}
            </p>
          )}
          {data.role === "CHALLENGER" && data.countdown_target && <Countdown target={data.countdown_target} />}
          {data.role === "CHALLENGER" && myStanding && (
            <p className="muted">
              Public standing: #{myStanding.rank} · {myStanding.points} points · {myStanding.solves} solve
              {myStanding.solves === 1 ? "" : "s"}
            </p>
          )}
        </section>

        <CompetitionsSection data={data} />

        {data.role === "CHALLENGER" ? (
          <div className="landing-grid dashboard-grid">
            <section className="section-block" data-tour="challenges" aria-labelledby="challenges-heading">
              <div className="section-head">
                <h2 id="challenges-heading">Challenges</h2>
                <div className="row-actions">
                  <span className={data.challenges?.available ? "status-dot available" : "status-dot"}>
                    {data.challenges?.available ? "Available" : "Not yet available"}
                  </span>
                  <Link to={`${workspaceLink}?tab=challenges`}>Open competition workspace</Link>
                </div>
              </div>
              <p className="muted">{data.challenges?.message}</p>
              {!data.approved && registration && (
                <p className="hint">Your application is waiting for verification and approval. You can still check your status here.</p>
              )}
              {data.challenges?.available && (data.challenges.items.length === 0) && (
                <p className="hint">No challenges are published yet. Check again when the organisers release them.</p>
              )}
              {data.challenges?.available && <ChallengeProgress items={data.challenges.items} />}
            </section>

            <section className="section-block" data-tour="leaderboard" aria-labelledby="dashboard-leaderboard-heading">
              <div className="section-head">
                <h2 id="dashboard-leaderboard-heading">Leaderboard</h2>
              </div>
              <LeaderboardTable data={data} />
            </section>

            <section className="section-block" data-tour="activity" aria-labelledby="activity-heading">
              <div className="section-head">
                <h2 id="activity-heading">Solve history</h2>
              </div>
              <SolveHistory history={data.solve_history ?? []} />
            </section>

            <section className="section-block" data-tour="announcements" aria-labelledby="announcements-heading">
              <div className="section-head">
                <h2 id="announcements-heading">Announcements</h2>
                <Link to="/notifications">All notifications</Link>
              </div>
              <Announcements data={data} />
            </section>

            <section className="section-block" data-tour="ticket" aria-labelledby="ticket-heading">
              <div className="section-head">
                <h2 id="ticket-heading">Competition ticket</h2>
                {data.ticket.available && <Link to="/ticket">Open ticket</Link>}
              </div>
              <p className="muted">{data.ticket.message}</p>
            </section>

          </div>
        ) : (
          <div className="landing-grid dashboard-grid">
            <section className="section-block" data-tour="event-info" aria-labelledby="guest-event-heading">
              <div className="section-head">
                <h2 id="guest-event-heading">Event information</h2>
              </div>
              {data.event ? (
                <>
                  <h3>{data.event.name}</h3>
                  <p className="prose">{data.event.description || "Event description will appear here."}</p>
                  {data.event.rules_text && (
                    <>
                      <p className="label-line">Rules</p>
                      <p className="prose">{data.event.rules_text}</p>
                    </>
                  )}
                </>
              ) : (
                <p className="muted">No published event yet.</p>
              )}
            </section>

            <section className="section-block" data-tour="schedule" aria-labelledby="guest-schedule-heading">
              <div className="section-head">
                <h2 id="guest-schedule-heading">Event schedule</h2>
              </div>
              {data.event ? (
                <dl className="details details-compact">
                  <div>
                    <dt>Registration opens</dt>
                    <dd>{formatDateTime(data.event.registration_opens_at)}</dd>
                  </div>
                  <div>
                    <dt>Registration closes</dt>
                    <dd>{formatDateTime(data.event.registration_closes_at)}</dd>
                  </div>
                  <div>
                    <dt>Event starts</dt>
                    <dd>{formatDateTime(data.event.starts_at)}</dd>
                  </div>
                  <div>
                    <dt>Event ends</dt>
                    <dd>{formatDateTime(data.event.ends_at)}</dd>
                  </div>
                  <div>
                    <dt>Timezone</dt>
                    <dd>{data.event.timezone}</dd>
                  </div>
                </dl>
              ) : (
                <p className="muted">Schedule will appear when an event is published.</p>
              )}
            </section>

            <section className="section-block" data-tour="leaderboard" aria-labelledby="guest-leaderboard-heading">
              <div className="section-head">
                <h2 id="guest-leaderboard-heading">Public leaderboard</h2>
              </div>
              <LeaderboardTable data={data} />
            </section>

            <section className="section-block" data-tour="announcements" aria-labelledby="guest-announcements-heading">
              <div className="section-head">
                <h2 id="guest-announcements-heading">Public announcements</h2>
                <div className="row-actions"><Link to={`${workspaceLink}?tab=challenges`}>Challenge metadata</Link><Link to="/notifications">All notifications</Link></div>
              </div>
              <Announcements data={data} />
            </section>

            <section className="section-block" data-tour="ticket" aria-labelledby="guest-ticket-heading">
              <div className="section-head">
                <h2 id="guest-ticket-heading">Guest ticket</h2>
                {data.ticket.available && <Link to="/ticket">Open ticket</Link>}
              </div>
              <p className="muted">{data.ticket.message}</p>
            </section>
          </div>
        )}

        <section className="section-block" data-tour="settings" aria-labelledby="dashboard-settings-heading">
          <div className="section-head">
            <h2 id="dashboard-settings-heading">Account and profile settings</h2>
          </div>
          <dl className="details details-compact">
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
          <label className="inline-check">
            <input
              type="checkbox"
              checked={data.public_listing_opt_out}
              disabled={savingPreference}
              onChange={(e) => void handlePreferenceChange(e.target.checked)}
            />
            Hide me from public listings and public competition activity
          </label>
          <p className="hint">
            Public standings show usernames and universities only. Your full name, email and registration number are never
            published.
          </p>
        </section>

        <div className="landing-grid dashboard-grid">
          <section className="section-block" aria-labelledby="dashboard-password-heading">
            <div className="section-head">
              <h2 id="dashboard-password-heading">Change password</h2>
            </div>
            <form className="stack-form" onSubmit={handlePasswordChange} noValidate>
              {passwordNotice && <div className="alert alert-success" role="status">{passwordNotice}</div>}
              {passwordError && <div className="alert alert-error" role="alert">{passwordError}</div>}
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
                <p className="hint">{PASSWORD_HINT}</p>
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
          </section>

          <section className="section-block" data-tour="help" aria-labelledby="dashboard-help-heading">
            <div className="section-head">
              <h2 id="dashboard-help-heading">Help and onboarding</h2>
            </div>
            <p className="muted">
              {data.role === "GUEST"
                ? "Guests can view event information, the schedule, public standings, announcements and their guest ticket. Challenge descriptions and flag submission are not available to guests."
                : "Challengers can open available challenges, submit flags and track solve history once the competition is active. If you need help, contact the event organisers."}
            </p>
            <button type="button" className="button button-secondary" onClick={() => void replayTour()}>
              Replay tour
            </button>
            <p className="hint">
              Tour status: {data.onboarding.completed ? "Completed" : "Not completed yet"}. You can replay it at any time.
            </p>
          </section>
        </div>

        {showTour && (
          <OnboardingTour
            steps={steps}
            busy={tourBusy}
            onFinish={() => void finishTour("complete")}
            onSkip={() => void finishTour("skip")}
          />
        )}
      </PageShell>
    </>
  );
}
