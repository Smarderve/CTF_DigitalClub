import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@iconify/react";
import checkIcon from "@iconify-icons/lucide/check";
import flagIcon from "@iconify-icons/lucide/flag";
import xIcon from "@iconify-icons/lucide/x";
import { api, ApiError } from "../api/client";
import type { ChallengeItem, SubmissionResult } from "../api/types";
import { useOptionalNotifications } from "../notifications/NotificationContext";
import { playFlagFeedbackSound } from "../notifications/notificationSound";
import FlagCelebration, { type FlagCelebrationData } from "./FlagCelebration";

type FlagPhase = "idle" | "incorrect" | "success" | "info";

type FlagResponse = SubmissionResult & {
  result?: string;
};

function isSubmissionResult(value: unknown): value is FlagResponse {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<FlagResponse>;
  return typeof candidate.correct === "boolean";
}

function soundAllowed(settings: { sound_enabled?: boolean; disabled_categories?: string[] } | null | undefined): boolean {
  if (!settings) return true;
  if (settings.sound_enabled === false) return false;
  return !(settings.disabled_categories ?? []).includes("CHALLENGES");
}

function successMessage(response: FlagResponse): string {
  const points = Number(response.points_awarded ?? 0);
  const detail =
    points > 0 || response.first_blood
      ? ` +${points} points.${response.first_blood ? ` First Blood! +${response.first_blood_bonus ?? 0} bonus.` : ""}`
      : "";
  return detail;
}

export default function FlagSubmissionForm({
  challenge,
  onSolved,
  inputId = "flag-input",
}: {
  challenge: Pick<ChallengeItem, "id" | "title" | "solved" | "timer_status">;
  onSolved?: (result: SubmissionResult) => void | Promise<void>;
  inputId?: string;
}) {
  const notifications = useOptionalNotifications();
  const [flag, setFlag] = useState("");
  const [phase, setPhase] = useState<FlagPhase>("idle");
  const [response, setResponse] = useState<FlagResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [localSolved, setLocalSolved] = useState(false);
  const [celebration, setCelebration] = useState<FlagCelebrationData | null>(null);
  const inFlightRef = useRef(false);
  const seenEventsRef = useRef<Set<string>>(new Set());
  const firstBloodTimerRef = useRef<number | null>(null);

  const feedbackId = `${inputId}-feedback`;

  useEffect(() => {
    if (firstBloodTimerRef.current !== null) {
      window.clearTimeout(firstBloodTimerRef.current);
      firstBloodTimerRef.current = null;
    }
    setFlag("");
    setPhase("idle");
    setResponse(null);
    setErrorMessage("");
    setSubmitting(false);
    setShaking(false);
    setShakeKey(0);
    setLocalSolved(false);
    setCelebration(null);
    inFlightRef.current = false;
    seenEventsRef.current = new Set();
  }, [challenge.id]);

  useEffect(() => {
    return () => {
      if (firstBloodTimerRef.current !== null) {
        window.clearTimeout(firstBloodTimerRef.current);
        firstBloodTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!shaking) return undefined;
    const timer = window.setTimeout(() => setShaking(false), 450);
    return () => window.clearTimeout(timer);
  }, [shaking, shakeKey]);

  const dismissCelebration = useCallback(() => setCelebration(null), []);

  function clearTransientFeedback() {
    if (phase === "incorrect" || phase === "info") {
      setPhase("idle");
      setResponse(null);
    }
    if (errorMessage) setErrorMessage("");
    setShaking(false);
  }

  async function submitFlag(event: FormEvent) {
    event.preventDefault();
    if (inFlightRef.current || submitting || localSolved || challenge.solved) return;
    if (!flag.trim()) return;
    inFlightRef.current = true;
    setSubmitting(true);
    setErrorMessage("");
    try {
      const raw: unknown = await api.submitFlag(challenge.id, flag);
      if (!isSubmissionResult(raw)) {
        setErrorMessage("The server returned an unexpected response. Please try again.");
        return;
      }
      const result = raw;

      if (result.correct === true && result.duplicate !== true) {
        const eventKey =
          result.submission_id != null
            ? `submission:${result.submission_id}`
            : `${challenge.id}:${result.result ?? "CORRECT"}:${result.points_awarded ?? 0}:${result.first_blood ? "first" : "solve"}`;
        const isNewEvent = !seenEventsRef.current.has(eventKey);
        if (isNewEvent) seenEventsRef.current.add(eventKey);

        setPhase("success");
        setResponse(result);
        setLocalSolved(true);
        setShaking(false);
        if (isNewEvent) {
          const firstBlood = result.first_blood === true;
          const celebrationData: FlagCelebrationData = {
            kind: firstBlood ? "FIRST_BLOOD" : "SOLVE",
            challengeTitle: challenge.title,
            pointsAwarded: Number(result.points_awarded ?? 0),
            firstBloodBonus: Number(result.first_blood_bonus ?? 0),
            eventKey,
          };
          const playFeedbackSound = () => {
            if (soundAllowed(notifications?.settings)) {
              playFlagFeedbackSound(firstBlood ? "FIRST_BLOOD" : "CORRECT");
            }
          };
          if (firstBlood) {
            // Let the green success state register before the First Blood achievement takes over.
            if (firstBloodTimerRef.current !== null) {
              window.clearTimeout(firstBloodTimerRef.current);
            }
            firstBloodTimerRef.current = window.setTimeout(() => {
              firstBloodTimerRef.current = null;
              playFeedbackSound();
              setCelebration(celebrationData);
            }, 280);
          } else {
            playFeedbackSound();
            setCelebration(celebrationData);
          }
        }
        try {
          await onSolved?.(result);
        } catch {
          // The authoritative success response stays visible even if a refresh fails.
        }
        return;
      }

      if (result.duplicate === true || result.result === "DUPLICATE") {
        setPhase("info");
        setResponse(result);
        setLocalSolved(true);
        setShaking(false);
        setErrorMessage("");
        try {
          await onSolved?.(result);
        } catch {
          // Keep the duplicate notice visible if the refresh fails.
        }
        return;
      }

      if (result.correct === false && result.result === "INCORRECT") {
        setPhase("incorrect");
        setResponse(result);
        setErrorMessage("");
        setShaking(true);
        setShakeKey((value) => value + 1);
        if (soundAllowed(notifications?.settings)) {
          playFlagFeedbackSound("INCORRECT");
        }
        return;
      }

      setPhase("idle");
      setErrorMessage("The server returned an unexpected response. Please try again.");
    } catch (err) {
      // Network, server, session and rate-limit failures are not incorrect flags.
      if (err instanceof ApiError) {
        setErrorMessage(
          err.status === 401
            ? "Your session has expired. Sign in again before submitting."
            : err.message || "Flag could not be submitted. Please try again.",
        );
      } else {
        setErrorMessage("Flag could not be submitted. Check your connection and try again.");
      }
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  if ((challenge.solved || localSolved) && phase !== "success" && phase !== "info") {
    return <p className="submission-feedback correct">You already solved this challenge.</p>;
  }

  const status = phase === "incorrect" ? "is-incorrect" : phase === "success" ? "is-success" : "";
  return (
    <>
      <form className="flag-form ctf-flag-form" onSubmit={submitFlag} noValidate>
        <div className="field ctf-flag-field">
          <label htmlFor={inputId}>Flag</label>
          <div
            className={`ctf-flag-input-wrap${status ? ` ${status}` : ""}${shaking ? " is-shaking" : ""}`}
            data-shake-count={shakeKey}
            onAnimationEnd={() => setShaking(false)}
          >
            <input
              id={inputId}
              value={flag}
              onChange={(event) => {
                setFlag(event.target.value);
                clearTransientFeedback();
              }}
              autoComplete="off"
              spellCheck={false}
              placeholder="flag{...}"
              required
              disabled={phase === "success" || localSolved || Boolean(challenge.solved)}
              aria-invalid={phase === "incorrect"}
              aria-describedby={phase !== "idle" || errorMessage ? feedbackId : undefined}
            />
            {phase === "incorrect" && (
              <span className="ctf-flag-input-icon is-error" aria-hidden="true" data-testid="flag-error-icon">
                <Icon icon={xIcon as never} width={17} height={17} />
              </span>
            )}
            {phase === "success" && (
              <span className="ctf-flag-input-icon is-success" aria-hidden="true" data-testid="flag-success-icon">
                <Icon icon={checkIcon as never} width={17} height={17} />
              </span>
            )}
          </div>
          {phase === "incorrect" && (
            <p id={feedbackId} className="ctf-flag-feedback is-error" role="alert">
              Incorrect flag. Try again.
            </p>
          )}
          {phase === "success" && response && (
            <p id={feedbackId} className="ctf-flag-feedback is-success" role="status">
              <strong>Correct flag! Challenge conquered.</strong>
              <span>{successMessage(response)}</span>
            </p>
          )}
          {phase === "info" && (
            <p id={feedbackId} className="ctf-flag-feedback is-info" role="status">
              You have already solved this challenge.
            </p>
          )}
          {errorMessage && (
            <p id={feedbackId} className="ctf-flag-feedback is-error is-server" role="alert">
              {errorMessage}
            </p>
          )}
        </div>
        <button
          className="button"
          type="submit"
          disabled={submitting || !flag.trim() || localSolved || Boolean(challenge.solved)}
        >
          <Icon icon={flagIcon as never} width={16} height={16} aria-hidden="true" />
          {submitting ? "Checking…" : "Submit flag"}
        </button>
      </form>
      <FlagCelebration celebration={celebration} onDismiss={dismissCelebration} />
    </>
  );
}
