import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Icon } from "@iconify/react";
import checkIcon from "@iconify-icons/lucide/check";
import trophyIcon from "@iconify-icons/lucide/trophy";
import xIcon from "@iconify-icons/lucide/x";

export type FlagCelebrationKind = "FIRST_BLOOD" | "SOLVE";

export type FlagCelebrationData = {
  kind: FlagCelebrationKind;
  challengeTitle: string;
  pointsAwarded: number;
  firstBloodBonus: number;
  eventKey: string;
};

export function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia(query);
    const update = () => setReduced(media.matches);
    update();
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", update);
      return () => media.removeEventListener("change", update);
    }
    return undefined;
  }, []);

  return reduced;
}

const FIRST_BLOOD_DURATION_MS = 4200;
const SOLVE_DURATION_MS = 2600;

export default function FlagCelebration({
  celebration,
  onDismiss,
}: {
  celebration: FlagCelebrationData | null;
  onDismiss: () => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const dismissRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!celebration) return undefined;
    const duration = celebration.kind === "FIRST_BLOOD" ? FIRST_BLOOD_DURATION_MS : SOLVE_DURATION_MS;
    const timer = window.setTimeout(onDismiss, duration);
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", handleKey);
    if (celebration.kind === "FIRST_BLOOD") {
      window.setTimeout(() => dismissRef.current?.focus(), 0);
    }
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleKey);
    };
  }, [celebration, onDismiss]);

  if (!celebration) return null;

  const firstBlood = celebration.kind === "FIRST_BLOOD";
  const particleCount = firstBlood ? 18 : 8;
  const particles = Array.from({ length: particleCount }, (_, index) => (
    <span key={index} style={{ "--i": index } as CSSProperties} />
  ));

  if (firstBlood) {
    return (
      <div
        className="ctf-celebration-layer is-first-blood"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ctf-first-blood-title"
        aria-describedby="ctf-first-blood-description"
        data-celebration="first_blood"
        data-event-key={celebration.eventKey}
      >
        <div className="ctf-celebration-backdrop" aria-hidden="true" />
        <section className={`ctf-celebration-card${reducedMotion ? " is-reduced-motion" : ""}`}>
          <span className="ctf-celebration-accent" aria-hidden="true" />
          {!reducedMotion && (
            <div className="ctf-celebration-particles" aria-hidden="true">
              {particles}
            </div>
          )}
          <div className="ctf-celebration-icon" aria-hidden="true">
            <Icon icon={trophyIcon as never} width={34} height={34} />
          </div>
          <p className="ctf-celebration-kicker">First Blood earned</p>
          <h2 id="ctf-first-blood-title" className="ctf-celebration-title">
            FIRST BLOOD
          </h2>
          <p className="ctf-celebration-headline">YOU GOT THERE FIRST!</p>
          <p id="ctf-first-blood-description" className="ctf-celebration-copy">
            You are the first competitor to conquer <strong>{celebration.challengeTitle}</strong>.
          </p>
          {(celebration.pointsAwarded > 0 || celebration.firstBloodBonus > 0) && (
            <p className="ctf-celebration-points">
              {celebration.pointsAwarded > 0 ? `+${celebration.pointsAwarded} points` : ""}
              {celebration.pointsAwarded > 0 && celebration.firstBloodBonus > 0 ? " · " : ""}
              {celebration.firstBloodBonus > 0 ? `+${celebration.firstBloodBonus} First Blood bonus` : ""}
            </p>
          )}
          <button
            ref={dismissRef}
            type="button"
            className="button ctf-celebration-dismiss"
            onClick={onDismiss}
          >
            Continue
          </button>
          <p className="ctf-celebration-hint">Press Esc to return to the challenge</p>
        </section>
      </div>
    );
  }

  return (
    <div
      className="ctf-celebration-layer is-solve"
      role="status"
      aria-live="polite"
      data-celebration="solve"
      data-event-key={celebration.eventKey}
    >
      <section className={`ctf-celebration-card${reducedMotion ? " is-reduced-motion" : ""}`}>
        <span className="ctf-celebration-accent" aria-hidden="true" />
        {!reducedMotion && (
          <div className="ctf-celebration-particles" aria-hidden="true">
            {particles}
          </div>
        )}
        <button
          type="button"
          className="ctf-celebration-close"
          aria-label="Dismiss celebration"
          onClick={onDismiss}
        >
          <Icon icon={xIcon as never} width={15} height={15} aria-hidden="true" />
        </button>
        <div className="ctf-celebration-icon is-solve-icon" aria-hidden="true">
          <Icon icon={checkIcon as never} width={24} height={24} />
        </div>
        <p className="ctf-celebration-kicker">Flag accepted</p>
        <h2 className="ctf-celebration-title is-solve-title">CHALLENGE CONQUERED!</h2>
        <p className="ctf-celebration-copy">
          You&apos;ve successfully solved <strong>{celebration.challengeTitle}</strong>.
        </p>
        {celebration.pointsAwarded > 0 && (
          <p className="ctf-celebration-points">+{celebration.pointsAwarded} points added to your score</p>
        )}
      </section>
    </div>
  );
}
