import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError } from "../api/client";
import type { ChallengeTimerState } from "../api/types";
import { formatElapsedMs } from "../format";

const STATUS_LABELS: Record<ChallengeTimerState["status"], string> = {
  NOT_STARTED: "Not started",
  RUNNING: "Running",
  PAUSED: "Paused",
  COMPLETED: "Completed",
};

export default function ChallengeTimer({
  challengeId,
  solved,
}: {
  challengeId: number;
  solved: boolean;
}) {
  const [timer, setTimer] = useState<ChallengeTimerState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [tick, setTick] = useState(0);
  const anchorRef = useRef<{ clientMs: number; elapsedMs: number; running: boolean } | null>(null);
  const apiRef = useRef(api);
  const challengeIdRef = useRef(challengeId);

  useEffect(() => {
    challengeIdRef.current = challengeId;
    apiRef.current = api;
  }, [challengeId]);

  const applyTimer = useCallback((next: ChallengeTimerState) => {
    const clientMs = Date.now();
    const serverMs = Date.parse(next.server_time);
    const offset = Number.isNaN(serverMs) ? 0 : serverMs - clientMs;
    anchorRef.current = {
      clientMs: clientMs + offset,
      elapsedMs: next.elapsed_ms,
      running: next.running,
    };
    setTimer(next);
    setTick((value) => value + 1);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.getChallengeTimer(challengeId);
      applyTimer(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Timer could not be loaded.");
    } finally {
      setLoading(false);
    }
  }, [challengeId, applyTimer]);

  useEffect(() => {
    void load();
  }, [load, solved]);

  const running = Boolean(timer?.running && timer?.status === "RUNNING");
  useEffect(() => {
    if (!running) return;
    const interval = window.setInterval(() => setTick((value) => value + 1), 1000);
    return () => window.clearInterval(interval);
  }, [running]);

  const elapsedMs = useMemo(() => {
    if (!anchorRef.current) return 0;
    const anchor = anchorRef.current;
    if (!anchor.running) return anchor.elapsedMs;
    return anchor.elapsedMs + Math.max(0, Date.now() - anchor.clientMs);
  }, [timer, tick]);

  async function action(nextAction: "start" | "pause" | "resume" | "reset") {
    setPending(true);
    setError("");
    try {
      const data = await apiRef.current.challengeTimerAction(challengeIdRef.current, nextAction);
      applyTimer(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Timer update failed.");
      if (err instanceof ApiError && err.status === 409) {
        await load();
      }
    } finally {
      setPending(false);
    }
  }

  async function startChallengeAttempt() {
    setPending(true);
    setError("");
    try {
      const started = await apiRef.current.startChallenge(challengeIdRef.current);
      applyTimer(started);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The challenge could not be started.");
    } finally {
      setPending(false);
    }
  }

  if (loading && !timer) {
    return (
      <section className="ctf-challenge-timer" aria-label="Challenge timer">
        <p className="ctf-muted" role="status">Loading timer…</p>
      </section>
    );
  }

  const status = solved && timer?.status !== "COMPLETED" ? (timer?.status ?? "NOT_STARTED") : timer?.status ?? "NOT_STARTED";
  const completed = status === "COMPLETED";

  return (
    <section className="ctf-challenge-timer" aria-label="Challenge timer">
      <div className="ctf-challenge-timer-head">
        <div>
          <p className="ctf-challenge-timer-label">Solving timer</p>
          <strong className="ctf-challenge-timer-value" aria-live="off">
            {formatElapsedMs(timer?.status === "COMPLETED" ? timer.elapsed_ms : elapsedMs)}
          </strong>
        </div>
        <span className={`ctf-challenge-timer-status is-${status.toLowerCase()}`}>
          {solved && status !== "COMPLETED" ? "Solved" : STATUS_LABELS[status]}
        </span>
      </div>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      {!solved && (
        <div className="ctf-challenge-timer-actions">
          {status === "NOT_STARTED" && (
            <button type="button" className="button button-small" disabled={pending} onClick={() => void startChallengeAttempt()}>
              Start timer
            </button>
          )}
          {status === "RUNNING" && (
            <button type="button" className="button button-secondary button-small" disabled={pending} onClick={() => void action("pause")}>
              Pause
            </button>
          )}
          {status === "PAUSED" && (
            <button type="button" className="button button-small" disabled={pending} onClick={() => void action("resume")}>
              Resume
            </button>
          )}
          {status !== "NOT_STARTED" && (
            <button type="button" className="button button-quiet button-small" disabled={pending} onClick={() => void action("reset")}>
              Reset timer
            </button>
          )}
        </div>
      )}
      <p className="ctf-challenge-timer-note">Time is recorded by the server for your account only.</p>
    </section>
  );
}
