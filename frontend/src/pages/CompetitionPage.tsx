import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ChallengeItem, DashboardData, SubmissionHistoryItem, SubmissionResult } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { PageShell, TopBar } from "../components/Layout";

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
          if (selected) {
            const fresh = data.challenges.find((item) => item.id === selected.id) ?? null;
            setSelected(fresh);
          }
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
  }, [selected]);

  useEffect(() => {
    void load();
  }, [session]);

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

  const openChallenge = async (id: number) => {
    setResult(null);
    setFlag("");
    try {
      const detail = await api.getChallenge(id);
      setSelected(detail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be loaded.");
    }
  };

  const unlockHint = async (challengeId: number, hintId: number) => {
    try {
      const hint = await api.unlockHint(challengeId, hintId);
      setSelected((current) => (current ? { ...current, hints: current.hints?.map((item) => (item.id === hintId ? { ...item, ...hint, unlocked: true } : item)) } : current));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hint could not be unlocked.");
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    try {
      const response = await api.submitFlag(selected.id, flag);
      setResult(response);
      setFlag("");
      await load();
      const fresh = await api.getChallenge(selected.id);
      setSelected(fresh);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Flag could not be submitted.");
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
      <TopBar>
        <Link to="/">Dashboard</Link>
        {!isGuest && <Link to="/ticket">My ticket</Link>}
        <span className="nav-session">{session?.user.username ?? session?.user.email}</span>
      </TopBar>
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
        {loading && <p role="status">Loading competition…</p>}
        {dashboard && isGuest && (
          <>
            <p className="hint">Guest view shows challenge names, categories and difficulty only. Challenge descriptions, hints and files need an approved competitor registration.</p>
            {metadata.length === 0 ? (
              <p className="muted">No released challenges yet.</p>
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
                        <td>{item.difficulty}</td>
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
                <p className="eyebrow">Not available yet</p>
                <h2>Challenges are locked</h2>
                <p>{message || "Challenges become available when the competition begins and your registration is approved."}</p>
              </div>
            )}
            {available && (
              <div className="split-layout">
                <section className="section-block">
                  <h2>Released challenges</h2>
                  {challenges.length === 0 ? (
                    <p className="muted">No challenges are released yet.</p>
                  ) : (
                    <div className="list-stack">
                      {challenges.map((item) => (
                        <button key={item.id} type="button" className="challenge-row panel panel-subtle" onClick={() => void openChallenge(item.id)}>
                          <strong>{item.title}</strong>
                          <span className="hint">
                            {item.category} · {item.difficulty} · {item.current_points} pts {item.solved ? "· Solved" : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
                <section className="section-block">
                  {selected ? (
                    <article className="panel">
                      <div className="section-head">
                        <h2>{selected.title}</h2>
                        <span className="badge">
                          {selected.category} · {selected.difficulty}
                        </span>
                      </div>
                      <p className="hint">
                        {selected.points_mode === "DYNAMIC" ? "Dynamic score" : "Fixed score"}: {selected.current_points} points · {selected.solve_count ?? 0} solves
                      </p>
                      <p className="prose">{selected.description}</p>
                      {(selected.attachments ?? []).length > 0 && (
                        <>
                          <h3>Attachments</h3>
                          <ul>
                            {selected.attachments?.map((file) => (
                              <li key={file.id}>
                                <button type="button" className="link-button" onClick={() => void download(selected.id, file.id, file.filename)}>
                                  Download {file.filename}
                                </button>{" "}
                                <span className="hint">({file.size} bytes)</span>
                              </li>
                            ))}
                          </ul>
                        </>
                      )}
                      {(selected.hints ?? []).length > 0 && (
                        <>
                          <h3>Hints {selected.hint_limit != null ? `(limit ${selected.hint_limit})` : "(free)"}</h3>
                          <div className="list-stack">
                            {selected.hints?.map((hint) => (
                              <div key={hint.id} className="panel panel-subtle">
                                <strong>{hint.order}. {hint.title}</strong>
                                {hint.unlocked && hint.body ? (
                                  <p>{hint.body}</p>
                                ) : (
                                  <button type="button" className="button button-secondary button-small" onClick={() => void unlockHint(selected.id, hint.id)}>
                                    Unlock free hint
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </>
                      )}
                      {selected.solved ? (
                        <p className="alert alert-success">You already solved this challenge.</p>
                      ) : (
                        <form className="stack-form" onSubmit={submit}>
                          <div className="field">
                            <label htmlFor="flag-input">Submit flag</label>
                            <input id="flag-input" value={flag} onChange={(e) => setFlag(e.target.value)} autoComplete="off" required />
                          </div>
                          <button className="button" type="submit">
                            Submit flag
                          </button>
                        </form>
                      )}
                      {result && (
                        <p className={result.correct ? "alert alert-success" : "alert alert-error"} role="status">
                          {result.message} {result.correct ? `+${result.points_awarded} points` : ""} {result.first_blood ? "First blood!" : ""}
                        </p>
                      )}
                    </article>
                  ) : (
                    <p className="muted">Select a challenge to view its description, hints and attachments.</p>
                  )}
                </section>
              </div>
            )}
            <section className="section-block">
              <h2>My submission history</h2>
              {history.length === 0 ? (
                <p className="muted">No submissions yet.</p>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Challenge</th>
                        <th>Result</th>
                        <th>Points</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((item) => (
                        <tr key={item.id}>
                          <td>{item.challenge.title}</td>
                          <td>{item.result}</td>
                          <td>{item.points_awarded}</td>
                          <td>{new Date(item.created_at).toLocaleString()}</td>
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
