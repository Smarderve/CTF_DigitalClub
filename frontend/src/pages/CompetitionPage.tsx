import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ChallengeItem, DashboardData, SubmissionHistoryItem, SubmissionResult } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { PageShell, TopBar } from "../components/Layout";
import {
  difficultyLabels,
  formatBytes,
  formatDateTime,
  labelFor,
  pointsModeLabels,
  statusClass,
  submissionResultLabels,
} from "../format";

export default function CompetitionPage() {
  const { session } = useAuth();
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [metadata, setMetadata] = useState<ChallengeItem[]>([]);
  const [available, setAvailable] = useState(true);
  const [message, setMessage] = useState("");
  const [selected, setSelected] = useState<ChallengeItem | null>(null);
  const [history, setHistory] = useState<SubmissionHistoryItem[]>([]);
  const [flag, setFlag] = useState("");
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [search, setSearch] = useState("");
  const [unlockingHint, setUnlockingHint] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const failures = useRef(0);
  const timer = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const dash = await api.getDashboard();
      setDashboard(dash);
      if (dash.role === "GUEST") {
        if (dash.event) {
          const data = await api.getEventChallengeMetadata(dash.event.slug);
          setMetadata(data.results);
        }
        setChallenges([]);
      } else {
        try {
          const data = await api.getChallenges();
          setAvailable(data.available);
          setMessage(data.message);
          setChallenges(data.challenges);
          setSelected((current) => {
            if (!current) return current;
            return data.challenges.find((item) => item.id === current.id) ?? current;
          });
          if (data.available) {
            const sub = await api.getSubmissionHistory();
            setHistory(sub.results);
          }
        } catch (err) {
          if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
            setAvailable(false);
            setMessage(err.message);
            setChallenges([]);
          } else {
            throw err;
          }
        }
      }
      failures.current = 0;
      setError("");
    } catch (err) {
      failures.current += 1;
      setError(err instanceof ApiError ? err.message : "Competition data could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, session]);

  useEffect(() => {
    let cancelled = false;
    const schedule = () => {
      const base = document.hidden ? 30000 : dashboard?.role === "GUEST" ? 10000 : session?.is_administrator ? 30000 : 5000;
      const delay = Math.min(base * Math.pow(2, Math.min(failures.current, 4)), 120000);
      timer.current = window.setTimeout(async () => {
        if (cancelled) return;
        if (!document.hidden || dashboard?.role !== "GUEST") await load();
        schedule();
      }, delay);
    };
    schedule();
    return () => {
      cancelled = true;
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [load, dashboard?.role, session?.is_administrator]);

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

  const openChallenge = async (id: number) => {
    setResult(null);
    setFlag("");
    setError("");
    try {
      const detail = await api.getChallenge(id);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be loaded.");
    }
  };

  const unlockHint = async (challengeId: number, hintId: number) => {
    setUnlockingHint(hintId);
    try {
      await api.unlockHint(challengeId, hintId);
      const refreshed = await api.getChallenge(challengeId);
      setSelected(refreshed);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hint could not be unlocked.");
    } finally {
      setUnlockingHint(null);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await api.submitFlag(selected.id, flag);
      setResult(response);
      setFlag("");
      await load();
      const fresh = await api.getChallenge(selected.id);
      setSelected(fresh);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Flag could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  };

  const download = async (challengeId: number, attachmentId: number, filename: string) => {
    try {
      const { blob, filename: serverName } = await api.downloadAttachment(challengeId, attachmentId);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = serverName || filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Attachment could not be downloaded.");
    }
  };

  const isGuest = dashboard?.role === "GUEST";

  return (
    <>
      <TopBar />
      <PageShell>
        <div className="section-head">
          <div>
            <p className="eyebrow">Competition</p>
            <h1>{isGuest ? "Challenge metadata" : "Challenges"}</h1>
          </div>
          <Link className="button button-secondary" to="/">
            Back to dashboard
          </Link>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {loading && <p role="status" className="muted">Loading competition…</p>}

        {dashboard && isGuest && (
          <>
            <p className="hint" style={{ marginBottom: 16 }}>
              Guest view shows challenge names, categories and difficulty only. Challenge descriptions, hints and files need an approved competitor registration.
            </p>
            {metadata.length === 0 ? (
              <div className="empty-state">No released challenges yet.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Category</th>
                      <th>Difficulty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {metadata.map((item) => (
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

        {dashboard && !isGuest && (
          <>
            {!available && (
              <div className="state-panel" role="status">
                <p className="eyebrow">Not available</p>
                <h2>Challenges are locked</h2>
                <p>{message || "Challenges become available when the competition begins and your registration is approved."}</p>
              </div>
            )}

            {available && challenges.length === 0 && (
              <div className="empty-state">No challenges are released yet. Check again soon.</div>
            )}

            {available && challenges.length > 0 && (
              <div className="challenge-workspace">
                <section className="challenge-list-panel" aria-label="Challenge list">
                  <div className="challenge-filters">
                    <label className="visually-hidden" htmlFor="challenge-search">
                      Search challenges
                    </label>
                    <input
                      id="challenge-search"
                      placeholder="Search challenges"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                    <div className="field-row" style={{ gap: 8 }}>
                      <label className="visually-hidden" htmlFor="challenge-category">
                        Category
                      </label>
                      <select id="challenge-category" value={category} onChange={(event) => setCategory(event.target.value)}>
                        <option value="ALL">All categories</option>
                        {categories.map((value) => (
                          <option key={value} value={value}>
                            {value}
                          </option>
                        ))}
                      </select>
                      <label className="visually-hidden" htmlFor="challenge-difficulty">
                        Difficulty
                      </label>
                      <select id="challenge-difficulty" value={difficulty} onChange={(event) => setDifficulty(event.target.value)}>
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
                          <h2>{selected.title}</h2>
                          <p className="challenge-meta muted" style={{ marginTop: 4 }}>
                            {selected.category} · {labelFor(difficultyLabels, selected.difficulty)}
                          </p>
                        </div>
                        {selected.solved && <span className="badge badge-success">Solved</span>}
                      </div>
                      <div className="challenge-detail-body">
                        <p className="hint">
                          {labelFor(pointsModeLabels, selected.points_mode)} score: {selected.current_points} points · {selected.solve_count ?? 0} solves
                        </p>
                        <p className="prose">{selected.description}</p>

                        {(selected.attachments ?? []).length > 0 && (
                          <div>
                            <h3>Attachments</h3>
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
                            <h3>
                              Hints {selected.hint_limit != null ? `(limit ${selected.hint_limit})` : "(free)"}
                            </h3>
                            <div className="hint-list" style={{ marginTop: 8 }}>
                              {selected.hints?.map((hint) => (
                                <div key={hint.id} className="hint-item">
                                  <h4>
                                    {hint.order}. {hint.title}
                                  </h4>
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
                          <form className="flag-form" onSubmit={submit}>
                            <div className="field">
                              <label htmlFor="flag-input">Submit flag</label>
                              <input
                                id="flag-input"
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

            <section className="section-block">
              <div className="section-head">
                <h2>My submission history</h2>
                <span className="muted">{history.length} attempt{history.length === 1 ? "" : "s"}</span>
              </div>
              {history.length === 0 ? (
                <div className="empty-state">No submissions yet. Your flag attempts appear here.</div>
              ) : (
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
                            <span className={statusClass(item.result)}>
                              {labelFor(submissionResultLabels, item.result)}
                            </span>
                          </td>
                          <td className="num">{item.points_awarded}</td>
                          <td>{formatDateTime(item.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </PageShell>
    </>
  );
}
