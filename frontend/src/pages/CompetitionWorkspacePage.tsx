import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import type {
  ChallengeItem,
  CompetitionWorkspace,
  DashboardLeaderboardEntry,
  SubmissionHistoryItem,
  SubmissionResult,
} from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import ChallengeResults from "../components/ChallengeResults";
import ParticipantAvatar from "../components/ParticipantAvatar";
import {
  announcementAudienceLabels,
  difficultyLabels,
  errorMessage,
  eventStateLabels,
  formatBytes,
  formatDateTime,
  formatEventDate,
  formatEventTimeRange,
  labelFor,
  pointsModeLabels,
  registrationStatusLabels,
  statusClass,
  submissionResultLabels,
  verificationStatusLabels,
} from "../format";

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "challenges", label: "Challenges" },
  { id: "scoreboard", label: "Scoreboard" },
  { id: "announcements", label: "Announcements" },
  { id: "rules", label: "Rules" },
] as const;

type TabId = (typeof TABS)[number]["id"];

function Countdown({ target, label }: { target: string; label: string }) {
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
    <div className="countdown" role="timer" aria-label={label}>
      {[
        [days, "days"],
        [hours, "hours"],
        [minutes, "minutes"],
        [seconds, "seconds"],
      ].map(([value, unit]) => (
        <span key={unit} className="countdown-unit">
          <strong>{String(value).padStart(2, "0")}</strong>
          <small>{unit}</small>
        </span>
      ))}
    </div>
  );
}

function Leaderboard({ rows }: { rows: DashboardLeaderboardEntry[] }) {
  if (rows.length === 0) return <p className="muted">No listed participants yet.</p>;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr>
            <th>Rank</th>
            <th>Participant</th>
            <th>University</th>
            <th className="num">Points</th>
            <th className="num">Solves</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.rank}-${row.username}`}>
              <td>{row.rank}</td>
              <td>@{row.username}</td>
              <td>{row.university?.short_name ?? "—"}</td>
              <td className="num">{row.points}</td>
              <td className="num">{row.solves}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HistoryTable({ history }: { history: SubmissionHistoryItem[] }) {
  if (history.length === 0) {
    return <div className="empty-state">No submissions yet. Your flag attempts appear here.</div>;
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

export default function CompetitionWorkspacePage() {
  const { slug = "" } = useParams();
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [workspace, setWorkspace] = useState<CompetitionWorkspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<ChallengeItem | null>(null);
  const [flag, setFlag] = useState("");
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const [challengeError, setChallengeError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [unlockingHint, setUnlockingHint] = useState<number | null>(null);
  const [category, setCategory] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [search, setSearch] = useState("");

  const rawTab = searchParams.get("tab") ?? "overview";
  const tab: TabId = TABS.some((item) => item.id === rawTab) ? (rawTab as TabId) : "overview";

  const load = useCallback(async () => {
    try {
      const data = await api.getCompetitionWorkspace(slug);
      setWorkspace(data);
      setError("");
    } catch (err) {
      setError(errorMessage(err, "The competition workspace could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    setWorkspace(null);
    setSelected(null);
    setResult(null);
    setChallengeError("");
    void load();
  }, [load, session]);

  const challenges = workspace?.challenges.items ?? [];
  const categories = useMemo(
    () => Array.from(new Set(challenges.map((item) => item.category).filter(Boolean))).sort(),
    [challenges],
  );
  const difficulties = useMemo(
    () => Array.from(new Set(challenges.map((item) => item.difficulty).filter(Boolean))),
    [challenges],
  );
  const visibleChallenges = useMemo(
    () =>
      challenges.filter((item) => {
        if (category !== "ALL" && item.category !== category) return false;
        if (difficulty !== "ALL" && item.difficulty !== difficulty) return false;
        if (search && !item.title.toLowerCase().includes(search.toLowerCase())) return false;
        return true;
      }),
    [challenges, category, difficulty, search],
  );

  function setTab(next: TabId) {
    const nextParams = new URLSearchParams(searchParams);
    if (next === "overview") nextParams.delete("tab");
    else nextParams.set("tab", next);
    setSearchParams(nextParams, { replace: true });
  }

  async function openChallenge(id: number) {
    setResult(null);
    setFlag("");
    setChallengeError("");
    try {
      setSelected(await api.getChallenge(id));
    } catch (err) {
      setChallengeError(errorMessage(err, "Challenge could not be loaded."));
    }
  }

  async function unlockHint(challengeId: number, hintId: number) {
    setUnlockingHint(hintId);
    try {
      await api.unlockHint(challengeId, hintId);
      setSelected(await api.getChallenge(challengeId));
      setChallengeError("");
    } catch (err) {
      setChallengeError(errorMessage(err, "Hint could not be unlocked."));
    } finally {
      setUnlockingHint(null);
    }
  }

  async function submitFlag(event: FormEvent) {
    event.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setChallengeError("");
    try {
      const response = await api.submitFlag(selected.id, flag);
      setResult(response);
      setFlag("");
      await load();
      setSelected(await api.getChallenge(selected.id));
    } catch (err) {
      setChallengeError(errorMessage(err, "Flag could not be submitted."));
    } finally {
      setSubmitting(false);
    }
  }

  async function download(challengeId: number, attachmentId: number, filename: string) {
    try {
      const { blob, filename: serverName } = await api.downloadAttachment(challengeId, attachmentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = serverName || filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setChallengeError(errorMessage(err, "Attachment could not be downloaded."));
    }
  }

  if (loading) {
    return (
      <AppShell>
        <div className="ctf-card" role="status">
          <div className="ctf-card-body">
            <p className="ctf-muted">Loading competition workspace…</p>
          </div>
        </div>
      </AppShell>
    );
  }

  if (error || !workspace) {
    return (
      <AppShell>
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h1>Workspace unavailable</h1>
            <p className="ctf-muted">{error || "This competition is not available."}</p>
            <div className="actions">
              <button type="button" className="button" onClick={() => void load()}>
                Try again
              </button>
              <Link className="button button-secondary" to="/">
                Back to dashboard
              </Link>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  const { event, registration } = workspace;
  const roleLabel = workspace.role === "GUEST" ? "Attendee" : "Competitor";
  const statusLabel =
    workspace.competition_status === "UPCOMING"
      ? "Upcoming competition"
      : workspace.competition_status === "ACTIVE"
        ? "Competition active"
        : workspace.competition_status === "COMPLETED"
          ? "Completed"
          : "Not started";

  return (
    <AppShell>
        <section className="workspace-hero ctf-workspace-hero">
          <div className="workspace-hero-copy">
            <div className="title-row">
              <h1>{event.name}</h1>
              <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
            </div>
            <p className="lead">{workspace.workspace_message}</p>
            <div className="event-detail-meta">
              <span className="meta-chip">{roleLabel}</span>
              <span className="meta-chip">{formatEventDate(event.starts_at, event.timezone)}</span>
              <span className="meta-chip">
                {formatEventTimeRange(event.starts_at, event.ends_at, event.timezone)} · {event.timezone}
              </span>
            </div>
            {workspace.role === "CHALLENGER" && workspace.countdown_target && (
              <Countdown target={workspace.countdown_target} label="Time until the competition starts" />
            )}
          </div>
          <aside className="workspace-access-card">
            <h2>{workspace.workspace_access ? "Workspace access" : "Workspace locked"}</h2>
            {registration ? (
              <dl className="details details-compact">
                <div>
                  <dt>Registration</dt>
                  <dd>
                    <span className={statusClass(registration.status)}>
                      {registrationStatusLabels[registration.status] ?? registration.status}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Participation</dt>
                  <dd>{registration.audience === "GUEST" ? "Attendee" : "Competitor"}</dd>
                </div>
                <div>
                  <dt>Verification</dt>
                  <dd>{verificationStatusLabels[registration.verification_status] ?? registration.verification_status}</dd>
                </div>
              </dl>
            ) : (
              <p className="muted">You have not joined this competition yet.</p>
            )}
            <div className="actions">
              {!registration && (
                <Link className="button" to="/register">
                  Register
                </Link>
              )}
              {registration && !workspace.approved && (
                <Link className="button" to="/applications">
                  View application status
                </Link>
              )}
              {workspace.approved && (
                <Link className="button button-secondary" to="/applications">
                  Application details
                </Link>
              )}
            </div>
          </aside>
        </section>

        <nav className="workspace-tabs" aria-label="Competition workspace">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`workspace-tab${tab === item.id ? " active" : ""}`}
              aria-current={tab === item.id ? "page" : undefined}
              onClick={() => setTab(item.id)}
            >
              {item.label}
              {item.id === "challenges" && workspace.progress && (
                <span className="workspace-tab-count">
                  {workspace.progress.solved_challenges}/{workspace.progress.released_challenges}
                </span>
              )}
            </button>
          ))}
        </nav>

        {tab === "overview" && (
          <div className="workspace-panel">
            <div className="landing-grid dashboard-grid">
              <section className="section-block">
                <h2>Overview</h2>
                {event.description ? (
                  <p className="prose">{event.description}</p>
                ) : (
                  <p className="muted">The organisers will publish the full description soon.</p>
                )}
                <dl className="details details-compact">
                  <div>
                    <dt>Starts</dt>
                    <dd>{formatDateTime(event.starts_at, event.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Ends</dt>
                    <dd>{formatDateTime(event.ends_at, event.timezone)}</dd>
                  </div>
                  <div>
                    <dt>Format</dt>
                    <dd>Individual competition · Challenger or Guest</dd>
                  </div>
                  <div>
                    <dt>Registration</dt>
                    <dd>{event.registration_open ? "Open now" : event.registration_message || "Not open"}</dd>
                  </div>
                </dl>
              </section>

              <section className="section-block">
                <h2>Progress</h2>
                {workspace.role === "CHALLENGER" && workspace.progress ? (
                  <dl className="workspace-stats">
                    <div>
                      <dt>Points</dt>
                      <dd>{workspace.progress.total_score}</dd>
                    </div>
                    <div>
                      <dt>Solved</dt>
                      <dd>
                        {workspace.progress.solved_challenges} / {workspace.progress.released_challenges}
                      </dd>
                    </div>
                    <div>
                      <dt>Public rank</dt>
                      <dd>{workspace.my_standing ? `#${workspace.my_standing.rank}` : "—"}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="muted">{workspace.challenges.message}</p>
                )}
                <p className="muted">
                  {workspace.stats.approved_participants} approved participant
                  {workspace.stats.approved_participants === 1 ? "" : "s"} · {workspace.stats.listed_participants} listed
                  on the scoreboard.
                </p>
                <div className="actions">
                  <button type="button" className="button" onClick={() => setTab("challenges")}>
                    Open challenges
                  </button>
                  <button type="button" className="button button-secondary" onClick={() => setTab("scoreboard")}>
                    View scoreboard
                  </button>
                </div>
              </section>
            </div>
          </div>
        )}

        {tab === "challenges" && (
          <div className="workspace-panel">
            <section className="section-block">
              <div className="section-head">
                <h2>{workspace.role === "GUEST" ? "Challenge lineup" : "Challenges"}</h2>
                <span className={workspace.challenges.available ? "badge badge-success" : "badge"}>
                  {workspace.challenges.available ? "Available now" : "Locked"}
                </span>
              </div>
              <p className="muted">{workspace.challenges.message}</p>

              {workspace.role === "GUEST" && workspace.approved && (
                <>
                  {workspace.challenges.metadata.length === 0 ? (
                    <div className="empty-state">No released challenges yet.</div>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Challenge</th>
                            <th>Category</th>
                            <th>Difficulty</th>
                          </tr>
                        </thead>
                        <tbody>
                          {workspace.challenges.metadata.map((item) => (
                            <tr key={item.id}>
                              <td>{item.title}</td>
                              <td>{item.category}</td>
                              <td>{labelFor(difficultyLabels, item.difficulty)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}

              {workspace.role === "CHALLENGER" && !workspace.approved && (
                <div className="state-panel workspace-locked-panel">
                  <p className="eyebrow">Approval required</p>
                  <h3>Challenges are locked</h3>
                  <p>{workspace.challenges.message}</p>
                  {registration ? (
                    <Link className="button" to="/applications">
                      View application status
                    </Link>
                  ) : (
                    <Link className="button" to="/register">
                      Register
                    </Link>
                  )}
                </div>
              )}

              {workspace.role === "CHALLENGER" && workspace.approved && !workspace.challenges.available && (
                <div className="state-panel workspace-locked-panel">
                  <p className="eyebrow">Not available</p>
                  <h3>Challenges are locked</h3>
                  <p>{workspace.challenges.message}</p>
                </div>
              )}

              {workspace.role === "CHALLENGER" && workspace.challenges.available && (
                <>
                  {challengeError && (
                    <div className="alert alert-error" role="alert">
                      {challengeError}
                    </div>
                  )}
                  {challenges.length === 0 ? (
                    <div className="empty-state">No challenges are released yet. Check again soon.</div>
                  ) : (
                    <div className="challenge-workspace">
                      <section className="challenge-list-panel" aria-label="Challenge list">
                        <div className="challenge-filters">
                          <label className="visually-hidden" htmlFor="workspace-challenge-search">
                            Search challenges
                          </label>
                          <input
                            id="workspace-challenge-search"
                            placeholder="Search challenges"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                          />
                          <div className="field-row" style={{ gap: 8 }}>
                            <label className="visually-hidden" htmlFor="workspace-challenge-category">
                              Category
                            </label>
                            <select
                              id="workspace-challenge-category"
                              value={category}
                              onChange={(e) => setCategory(e.target.value)}
                            >
                              <option value="ALL">All categories</option>
                              {categories.map((value) => (
                                <option key={value} value={value}>
                                  {value}
                                </option>
                              ))}
                            </select>
                            <label className="visually-hidden" htmlFor="workspace-challenge-difficulty">
                              Difficulty
                            </label>
                            <select
                              id="workspace-challenge-difficulty"
                              value={difficulty}
                              onChange={(e) => setDifficulty(e.target.value)}
                            >
                              <option value="ALL">All difficulties</option>
                              {difficulties.map((value) => (
                                <option key={value} value={value}>
                                  {labelFor(difficultyLabels, value)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="challenge-list">
                          {visibleChallenges.length === 0 ? (
                            <div className="empty-state" style={{ border: 0 }}>
                              No challenges match these filters.
                            </div>
                          ) : (
                            visibleChallenges.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                className={`challenge-row${selected?.id === item.id ? " selected" : ""}`}
                                onClick={() => void openChallenge(item.id)}
                                aria-pressed={selected?.id === item.id}
                              >
                                <strong>{item.title}</strong>
                                <span className="challenge-meta">
                                  <span>{item.category}</span>
                                  <span>· {labelFor(difficultyLabels, item.difficulty)}</span>
                                  <span>· {item.current_points ?? 0} pts</span>
                                  {item.solved && <span className="badge badge-success">Solved</span>}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </section>

                      <section className="challenge-detail" aria-live="polite">
                        {selected ? (
                          <article className="panel">
                            <div className="panel-head">
                              <div>
                                <h3>{selected.title}</h3>
                                <p className="challenge-meta muted" style={{ marginTop: 4 }}>
                                  {selected.category} · {labelFor(difficultyLabels, selected.difficulty)}
                                </p>
                              </div>
                              {selected.solved && <span className="badge badge-success">Solved</span>}
                            </div>
                            <div className="challenge-detail-body">
                              <p className="hint">
                                {labelFor(pointsModeLabels, selected.points_mode)} score: {selected.current_points} points ·{" "}
                                {selected.solve_count ?? 0} solves
                              </p>
                              <p className="prose">{selected.description}</p>

                              {(selected.attachments ?? []).length > 0 && (
                                <div>
                                  <h4>Attachments</h4>
                                  <ul className="attachment-list" style={{ marginTop: 8 }}>
                                    {selected.attachments?.map((file) => (
                                      <li key={file.id} className="attachment-item">
                                        <div>
                                          <strong>{file.filename}</strong>
                                          <p className="attachment-meta">{formatBytes(file.size)}</p>
                                        </div>
                                        <button
                                          type="button"
                                          className="button button-secondary button-small"
                                          onClick={() => void download(selected.id, file.id, file.filename)}
                                        >
                                          Download
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {(selected.hints ?? []).length > 0 && (
                                <div>
                                  <h4>
                                    Hints {selected.hint_limit != null ? `(limit ${selected.hint_limit})` : "(free)"}
                                  </h4>
                                  <div className="hint-list" style={{ marginTop: 8 }}>
                                    {selected.hints?.map((hint) => (
                                      <div key={hint.id} className="hint-item">
                                        <h5>
                                          {hint.order}. {hint.title}
                                        </h5>
                                        {hint.unlocked && hint.body ? (
                                          <p className="prose">{hint.body}</p>
                                        ) : (
                                          <button
                                            type="button"
                                            className="button button-secondary button-small"
                                            disabled={unlockingHint === hint.id}
                                            onClick={() => void unlockHint(selected.id, hint.id)}
                                          >
                                            {unlockingHint === hint.id ? "Unlocking…" : "Unlock free hint"}
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {selected.solved ? (
                                <p className="submission-feedback correct">You already solved this challenge.</p>
                              ) : (
                                <form className="flag-form" onSubmit={submitFlag}>
                                  <div className="field">
                                    <label htmlFor="workspace-flag">Submit flag</label>
                                    <input
                                      id="workspace-flag"
                                      value={flag}
                                      onChange={(e) => setFlag(e.target.value)}
                                      autoComplete="off"
                                      placeholder="flag{...}"
                                      required
                                    />
                                  </div>
                                  <button className="button" type="submit" disabled={submitting}>
                                    {submitting ? "Checking…" : "Submit flag"}
                                  </button>
                                </form>
                              )}

                              {result && (
                                <div
                                  className={`submission-feedback ${result.correct ? "correct" : "incorrect"}`}
                                  role="status"
                                >
                                  <strong>{result.correct ? "Correct" : "Incorrect"}.</strong> {result.message}{" "}
                                  {result.correct ? `+${result.points_awarded} points.` : ""}{" "}
                                  {result.first_blood ? "First blood!" : ""}
                                </div>
                              )}

                              <ChallengeResults challengeId={selected.id} />
                            </div>
                          </article>
                        ) : (
                          <div className="challenge-detail-note">
                            Select a challenge to view its description, hints and attachments.
                          </div>
                        )}
                      </section>
                    </div>
                  )}
                </>
              )}
            </section>

            {workspace.role === "CHALLENGER" && workspace.approved && (
              <section className="section-block">
                <div className="section-head">
                  <h2>My submission history</h2>
                  <span className="muted">
                    {workspace.submission_history.length} attempt
                    {workspace.submission_history.length === 1 ? "" : "s"}
                  </span>
                </div>
                <HistoryTable history={workspace.submission_history} />
              </section>
            )}
          </div>
        )}

        {tab === "scoreboard" && (
          <div className="workspace-panel">
            <section className="section-block">
              <div className="section-head">
                <h2>Scoreboard</h2>
                {workspace.leaderboard.frozen && <span className="badge badge-warning">Frozen</span>}
              </div>
              {workspace.leaderboard.frozen && (
                <p className="alert">
                  The live scoreboard is frozen. Results appear here after the organisers publish them.
                </p>
              )}
              {workspace.my_standing && (
                <p className="muted">
                  Your public standing: #{workspace.my_standing.rank} with {workspace.my_standing.points} points and{" "}
                  {workspace.my_standing.solves} solve{workspace.my_standing.solves === 1 ? "" : "s"}.
                </p>
              )}
              <Leaderboard rows={workspace.leaderboard.results} />
              <p className="hint">
                Public standings show usernames and universities only. Participants who opt out are hidden.
              </p>
              <p className="muted">
                {workspace.activity.length === 0
                  ? "No public solve activity yet."
                  : `${workspace.activity.length} recent public activity item${workspace.activity.length === 1 ? "" : "s"} recorded.`}
              </p>
              {workspace.activity.length > 0 && (
                <ul className="ctf-workspace-activity">
                  {(workspace.activity as Array<{
                    username: string;
                    avatar_url?: string | null;
                    avatar_variant?: import("../api/types").AvatarVariant | null;
                    challenge?: { id: number; title: string };
                    is_first_blood?: boolean;
                    solved_at?: string;
                  }>).slice(0, 5).map((item, index) => (
                    <li key={`${item.username}-${item.solved_at ?? index}`} className="ctf-workspace-activity-row">
                      <ParticipantAvatar
                        name={`@${item.username}`}
                        src={item.avatar_url}
                        variant={item.avatar_variant}
                        size="sm"
                      />
                      <span>
                        <strong>@{item.username}</strong>
                        {item.challenge?.title ? ` solved ${item.challenge.title}` : " solved a challenge"}
                        {item.is_first_blood ? " · First Blood" : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {tab === "announcements" && (
          <div className="workspace-panel">
            <section className="section-block">
              <h2>Announcements</h2>
              {workspace.announcements.length === 0 ? (
                <div className="empty-state">No announcements for this competition yet.</div>
              ) : (
                <div className="list-stack">
                  {workspace.announcements.map((item) => (
                    <article key={item.id} className="panel panel-subtle">
                      <div className="panel-head">
                        <h3>{item.title}</h3>
                        <span className="muted announcement-audience">{labelFor(announcementAudienceLabels, item.audience)}</span>
                      </div>
                      <p className="prose">{item.body}</p>
                      <p className="hint">{formatDateTime(item.published_at)}</p>
                    </article>
                  ))}
                </div>
              )}
              <p className="hint">
                <Link to="/notifications">All notifications</Link>
              </p>
            </section>
          </div>
        )}

        {tab === "rules" && (
          <div className="workspace-panel">
            <section className="section-block">
              <h2>Rules</h2>
              {event.rules_text ? (
                <p className="prose">{event.rules_text}</p>
              ) : (
                <p className="muted">The organisers have not published rules for this competition yet.</p>
              )}
              <dl className="details details-compact">
                <div>
                  <dt>Entry type</dt>
                  <dd>Individual competition. Teams are not used.</dd>
                </div>
                <div>
                  <dt>Participation</dt>
                  <dd>Challengers solve challenges and submit flags. Guests can follow released challenge metadata and the public scoreboard.</dd>
                </div>
                <div>
                  <dt>Flags</dt>
                  <dd>Flags are checked on the server. Correct submissions award the challenge score.</dd>
                </div>
              </dl>
            </section>
          </div>
        )}
    </AppShell>
  );
}
