import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import { DIGITAL_CLUB_GIRAFFE_HEIGHT, DIGITAL_CLUB_GIRAFFE_MARK, DIGITAL_CLUB_GIRAFFE_WIDTH } from "../brand";
import { TOUR_ROLE_LABELS } from "./GuidedTourContext";
import type { TourDefinition } from "./types";
import { trapFocus } from "./dom";

interface GuidedTourWelcomeProps {
  definition: TourDefinition;
  onStart: () => void;
  onLater: () => void;
}

export default function GuidedTourWelcome({ definition, onStart, onLater }: GuidedTourWelcomeProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const startRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => startRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onLater();
      } else if (event.key === "Tab") {
        trapFocus(event, dialogRef.current);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [onLater]);

  const roleLabel = TOUR_ROLE_LABELS[definition.role];
  return createPortal(
    <div className="guided-tour-welcome-layer">
      <div className="guided-tour-welcome-backdrop" aria-hidden="true" />
      <div
        ref={dialogRef}
        className="guided-tour-welcome"
        role="dialog"
        aria-modal="true"
        aria-labelledby="guided-tour-welcome-title"
        aria-describedby="guided-tour-welcome-desc"
      >
        <div className="guided-tour-welcome-top">
          <span className="guided-tour-welcome-mark" aria-hidden="true">
            <img src={DIGITAL_CLUB_GIRAFFE_MARK} alt="" width={DIGITAL_CLUB_GIRAFFE_WIDTH} height={DIGITAL_CLUB_GIRAFFE_HEIGHT} />
          </span>
          <button type="button" className="guided-tour-icon-button" aria-label="Close walkthrough introduction" title="Close" onClick={onLater}>
            <Icon icon={xIcon as never} width={17} height={17} aria-hidden="true" />
          </button>
        </div>
        <p className="guided-tour-eyebrow">KIUT Cyber Competition · {roleLabel} walkthrough</p>
        <h2 id="guided-tour-welcome-title">Welcome to KIUT Cyber Competition</h2>
        <p className="guided-tour-welcome-lead">Your competition experience starts here.</p>
        <p id="guided-tour-welcome-desc" className="guided-tour-welcome-body">
          {definition.welcomeBody}
        </p>
        <div className="guided-tour-welcome-meta">
          <span className="guided-tour-duration">About {definition.estimatedMinutes} minutes</span>
          <span className="guided-tour-count">{definition.steps.length} steps</span>
        </div>
        <div className="guided-tour-welcome-actions">
          <button ref={startRef} type="button" className="guided-tour-button is-primary" onClick={onStart}>
            Start walkthrough
          </button>
          <button type="button" className="guided-tour-button is-secondary" onClick={onLater}>
            Maybe later
          </button>
        </div>
        <p className="guided-tour-welcome-note">You can skip at any time and replay the tour from Help.</p>
      </div>
    </div>,
    document.body,
  );
}
