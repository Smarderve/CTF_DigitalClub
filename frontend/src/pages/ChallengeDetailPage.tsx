import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ChallengeItem, SubmissionResult } from "../api/types";
import AppShell from "../components/AppShell";
import ChallengeResults from "../components/ChallengeResults";
import ChallengeTimer from "../components/ChallengeTimer";
import { triggerDownload } from "../certificateDesign";
import { difficultyLabels, formatBytes, formatDateTime, labelFor, pointsModeLabels } from "../format";

const SECTION_HEADINGS = new Set(["Description", "Instructions", "Materials", "Notes"]);

function ChallengeBody({ text }: { text: string }) {
  const sections: Array<{ title: string; body: string }> = [];
  let title = "Description";
  let lines: string[] = [];
  const flush = () => {
    const body = lines.join("\n").trim();
    if (body) sections.push({ title, body });
  };
  for (const line of (text || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (SECTION_HEADINGS.has(trimmed)) {
      flush();
      title = trimmed;
      lines = [];
    } else {
      lines.push(line);
    }
  }
  flush();
  if (sections.length === 0) {
    return <p className="ctf-muted">No description provided.</p>;
  }
  return (
    <div className="ctf-challenge-sections">
      {sections.map((section, index) => (
        <section key={`${section.title}-${index}`}>
          <h2>{section.title}</h2>
          {section.title === "Materials" ? (
            <pre className="ctf-challenge-materials">{section.body}</pre>
          ) : (
            <p className="ctf-challenge-prose">{section.body}</p>
          )}
        </section>
      ))}
    </div>
  );
}

export default function ChallengeDetailPage() {
  const { id } = useParams();
  const challengeId = Number(id);
  const [challenge, setChallenge] = useState<ChallengeItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [flag, setFlag] = useState("");
  const [result, setResult] = useState<SubmissionResult | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [unlockingHint, setUnlockingHint] = useState<number | null>(null);

  const load = useCallback(async () => {
    if (!Number.isFinite(challengeId)) {
      setError("Challenge not found.");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await api.getChallenge(challengeId);
      setChallenge(data);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [challengeId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function unlockHint(hintId: number) {
    if (!challenge) return;
    setUnlockingHint(hintId);
    setActionError("");
    try {
      await api.unlockHint(challenge.id, hintId);
      const refreshed = await api.getChallenge(challenge.id);
      setChallenge(refreshed);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Hint could not be unlocked.");
    } finally {
      setUnlockingHint(null);
    }
  }

  async function submitFlag(event: FormEvent) {
    event.preventDefault();
    if (!challenge) return;
    setSubmitting(true);
    setActionError("");
    try {
      const response = await api.submitFlag(challenge.id, flag);
      setResult(response);
      setFlag("");
      if (response.correct) {
        const refreshed = await api.getChallenge(challenge.id);
        setChallenge(refreshed);
      }
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Flag could not be submitted.");
    } finally {
      setSubmitting(false);
    }
  }

  async function downloadAttachment(attachmentId: number, filename: string) {
    if (!challenge) return;
    setActionError("");
    try {
      const { blob, filename: serverName } = await api.downloadAttachment(challenge.id, attachmentId);
      triggerDownload(blob, serverName || filename);
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : "Attachment could not be downloaded.");
    }
  }

  return (
    <AppShell>
      <div className="ctf-challenge-back">
        <Link to="/challenges">← Back to challenges</Link>
      </div>

      {loading && (
        <p className="ctf-muted" role="status">
          Loading challenge…
        </p>
      )}

      {!loading && error && (
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h2>Challenge unavailable</h2>
            <p className="ctf-muted">{error}</p>
            <Link className="button button-secondary" to="/challenges">
              Back to challenges
            </Link>
          </div>
        </div>
      )}

      {!loading && !error && challenge && (
        <>
          <header className="ctf-page-head ctf-challenge-head">
            <div>
              <p className="ctf-challenge-category">{challenge.category}</p>
              <h1>{challenge.title}</h1>
            </div>
            <span className={`ctf-challenge-state ctf-challenge-state-lg${challenge.solved ? " solved" : ""}`}>
              {challenge.solved ? "Solved" : "Unsolved"}
            </span>
          </header>

          <div className="ctf-challenge-detail-grid">
            <article className="ctf-card ctf-challenge-main">
              <div className="ctf-card-body">
                <dl className="ctf-challenge-meta-grid">
                  <div>
                    <dt>Difficulty</dt>
                    <dd>{labelFor(difficultyLabels, challenge.difficulty)}</dd>
                  </div>
                  <div>
                    <dt>Points</dt>
                    <dd>{challenge.current_points ?? 0} pts</dd>
                  </div>
                  <div>
                    <dt>First Blood bonus</dt>
                    <dd>+{challenge.first_blood_bonus_points ?? 0} pts</dd>
                  </div>
                  <div>
                    <dt>Solves</dt>
                    <dd>{challenge.solve_count ?? 0}</dd>
                  </div>
                  <div>
                    <dt>Status</dt>
                    <dd>{challenge.solved ? "Completed" : "Available"}</dd>
                  </div>
                </dl>

                <div className={`ctf-challenge-first-blood${challenge.first_blood_at ? " is-claimed" : ""}`}>
                  {challenge.first_blood_at ? (
                    <>
                      <span className="ctf-first-blood-badge">First Blood</span>
                      <span>
                        {challenge.first_blood_username ? `@${challenge.first_blood_username} · ` : ""}
                        {formatDateTime(challenge.first_blood_at)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="ctf-first-blood-open">First Blood open</span>
                      <span>Be the first solver to earn +{challenge.first_blood_bonus_points ?? 0} bonus points.</span>
                    </>
                  )}
                </div>

                <p className="ctf-challenge-scoring">
                  {labelFor(pointsModeLabels, challenge.points_mode ?? "FIXED")} scoring
                  {challenge.attempt_count ? ` · ${challenge.attempt_count} attempts` : ""}
                </p>

                {actionError && (
                  <div className="alert alert-error" role="alert">
                    {actionError}
                  </div>
                )}

                <ChallengeBody text={challenge.description ?? ""} />

                {(challenge.attachments ?? []).length > 0 && (
                  <section className="ctf-challenge-section">
                    <h2>Attachments</h2>
                    <ul className="ctf-challenge-attachments">
                      {challenge.attachments?.map((file) => (
                        <li key={file.id}>
                          <div>
                            <strong>{file.filename}</strong>
                            <small>{formatBytes(file.size)}</small>
                          </div>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => void downloadAttachment(file.id, file.filename)}
                          >
                            Download
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {(challenge.hints ?? []).length > 0 && (
                  <section className="ctf-challenge-section">
                    <h2>
                      Hints {challenge.hint_limit != null ? `(limit ${challenge.hint_limit})` : "(free)"}
                    </h2>
                    <div className="ctf-challenge-hints">
                      {challenge.hints?.map((hint) => (
                        <div key={hint.id} className="ctf-challenge-hint">
                          <h3>
                            {hint.order}. {hint.title}
                          </h3>
                          {hint.unlocked && hint.body ? (
                            <p>{hint.body}</p>
                          ) : (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={unlockingHint === hint.id}
                              onClick={() => void unlockHint(hint.id)}
                            >
                              {unlockingHint === hint.id ? "Unlocking…" : "Unlock free hint"}
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            </article>

            <aside className="ctf-card ctf-challenge-submit">
              <div className="ctf-card-head">
                <h2>Submit flag</h2>
              </div>
              <div className="ctf-card-body">
                <ChallengeTimer challengeId={challenge.id} solved={Boolean(challenge.solved)} />
                {challenge.solved ? (
                  <p className="submission-feedback correct">You already solved this challenge.</p>
                ) : (
                  <form className="flag-form" onSubmit={submitFlag}>
                    <div className="field">
                      <label htmlFor="flag-input">Flag</label>
                      <input
                        id="flag-input"
                        value={flag}
                        onChange={(event) => setFlag(event.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="flag{...}"
                        required
                      />
                    </div>
                    <button className="button button-full" type="submit" disabled={submitting || !flag.trim()}>
                      {submitting ? "Checking…" : "Submit flag"}
                    </button>
                  </form>
                )}

                {result && (
                  <div
                    className={`submission-feedback ${result.correct ? "correct" : "incorrect"}`}
                    role="status"
                  >
                    <strong>{result.correct ? "Correct flag." : result.duplicate ? "Already solved." : "Incorrect flag."}</strong>{" "}
                    {result.message}{" "}
                    {result.correct ? `+${result.points_awarded} points.` : ""}{" "}
                    {result.first_blood ? `First Blood! +${result.first_blood_bonus ?? 0} bonus.` : ""}
                  </div>
                )}

                <ChallengeResults challengeId={challenge.id} />
              </div>
            </aside>
          </div>
        </>
      )}
    </AppShell>
  );
}
