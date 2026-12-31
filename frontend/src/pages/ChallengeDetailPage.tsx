import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import arrowLeftIcon from "@iconify-icons/lucide/arrow-left";
import downloadIcon from "@iconify-icons/lucide/download";
import flagIcon from "@iconify-icons/lucide/flag";
import { api, ApiError } from "../api/client";
import type { ChallengeItem } from "../api/types";
import AppShell from "../components/AppShell";
import ChallengeResults from "../components/ChallengeResults";
import FlagSubmissionForm from "../components/FlagSubmissionForm";
import ParticipantAvatar from "../components/ParticipantAvatar";
import ChallengeTimer from "../components/ChallengeTimer";
import { CategoryGlyph, DifficultyGlyph } from "../components/DashboardArt";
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
  const [unlockingHint, setUnlockingHint] = useState<number | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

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

  // Revalidate the open challenge page so a block or unpublish closes it quickly.
  useEffect(() => {
    if (!Number.isFinite(challengeId)) return;
    const refresh = () => {
      api
        .getChallenge(challengeId)
        .then((data) => {
          setChallenge(data);
          setError("");
        })
        .catch((err) => {
          setChallenge(null);
          setError(err instanceof ApiError ? err.message : "Challenge could not be loaded.");
        });
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [challengeId]);

  async function startChallenge(id: number) {
    setStarting(true);
    setStartError(null);
    setActionError("");
    try {
      const started = await api.startChallenge(id);
      const refreshed = await api.getChallenge(id);
      setChallenge({
        ...refreshed,
        timer_status: started.status,
        started_at: started.started_at,
      });
    } catch (err) {
      setStartError(err instanceof ApiError ? err.message : "The challenge could not be started.");
    } finally {
      setStarting(false);
    }
  }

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
        <Link to="/challenges">
          <Icon icon={arrowLeftIcon as never} width={15} height={15} aria-hidden="true" />
          Back to challenges
        </Link>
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
          <header className="ctf-page-head ctf-challenge-head" data-tour="competitor-challenge-detail">
            <div>
              <p className="ctf-challenge-category">
                <CategoryGlyph category={challenge.category} size={15} />
                {challenge.category}
              </p>
              <h1>
                <Icon icon={flagIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
                {challenge.title}
              </h1>
            </div>
            <span className={`ctf-challenge-state ctf-challenge-state-lg${challenge.solved ? " solved" : ""}`}>
              {challenge.solved ? "Solved" : challenge.timer_status === "RUNNING" ? "Active" : "Unstarted"}
            </span>
          </header>

          <div className="ctf-challenge-detail-grid">
            <article className="ctf-card ctf-challenge-main">
              <div className="ctf-card-body">
                <dl className="ctf-challenge-meta-grid">
                  <div>
                    <dt>Difficulty</dt>
                    <dd className="ctf-meta-with-icon">
                      <DifficultyGlyph difficulty={challenge.difficulty} size={15} />
                      {labelFor(difficultyLabels, challenge.difficulty)}
                    </dd>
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
                      <ParticipantAvatar
                        name={challenge.first_blood_username ? `@${challenge.first_blood_username}` : "First Blood"}
                        src={challenge.first_blood_avatar_url}
                        variant={challenge.first_blood_avatar_variant}
                        size="sm"
                      />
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

                {actionError && (
                  <div className="alert alert-error" role="alert">
                    {actionError}
                  </div>
                )}

                {startError && (
                  <div className="alert alert-error" role="alert">
                    {startError}
                  </div>
                )}

                <p className="ctf-challenge-scoring">
                  {labelFor(pointsModeLabels, challenge.points_mode ?? "FIXED")} scoring
                  {challenge.attempt_count != null && challenge.attempt_count ? ` · ${challenge.attempt_count} attempts` : ""}
                </p>

                {actionError && (
                  <div className="alert alert-error" role="alert">
                    {actionError}
                  </div>
                )}

                <ChallengeBody text={challenge.description ?? ""} />

                {challenge.attachments && challenge.attachments.length > 0 && (
                  <section className="ctf-challenge-section">
                    <h2>Attachments</h2>
                    {challenge.timer_status === "RUNNING" ? (
                      <ul className="ctf-challenge-attachments">
                        {challenge.attachments.map((file) => (
                          <li key={file.id}>
                            <div>
                              <strong>{file.filename}</strong>
                              <small>{formatBytes(file.size)}</small>
                            </div>
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={challenge.solved}
                              onClick={() => void downloadAttachment(file.id, file.filename)}
                            >
                              <Icon icon={downloadIcon as never} width={14} height={14} aria-hidden="true" />
                              Download
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="ctf-challenge-file-gate">
                        Challenge materials are protected. Start the challenge to download them.
                      </p>
                    )}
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

            <aside className="ctf-card ctf-challenge-submit" data-tour="competitor-challenge-workflow">
              <div className="ctf-card-head">
                <h2 className="ctf-card-heading">
                  <Icon icon={flagIcon as never} className="ctf-card-heading-icon" width={18} height={18} aria-hidden="true" />
                  Submit flag
                </h2>
              </div>
              <div className="ctf-card-body">
                <ChallengeTimer challengeId={challenge.id} solved={Boolean(challenge.solved)} />
                {!challenge.solved && challenge.timer_status === "PAUSED" ? (
                  <p className="ctf-muted">Resume the challenge timer before submitting a flag.</p>
                ) : (
                  <div data-tour="competitor-flag-input">
                  <FlagSubmissionForm
                    challenge={challenge}
                    inputId="flag-input"
                    onSolved={async () => {
                      const refreshed = await api.getChallenge(challenge.id);
                      setChallenge(refreshed);
                    }}
                  />
                  </div>
                )}

                {!challenge.solved && challenge.timer_status !== "RUNNING" && (
                  <div className="ctf-challenge-start-block" data-tour="competitor-challenge-start">
                    <button
                      type="button"
                      className="button button-full button-start"
                      disabled={starting}
                      onClick={() => void startChallenge(challenge.id)}
                    >
                      {starting ? "Starting…" : "Start Challenge"}
                    </button>
                    <p className="ctf-challenge-start-note">
                      You must start the challenge before downloading files or submitting a flag.
                    </p>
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
