import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import { TOUR_ROLE_LABELS, useGuidedTour } from "./GuidedTourContext";
import { trapFocus } from "./dom";

export function TourHelpContent({ onActionComplete }: { onActionComplete?: () => void } = {}) {
  const { role, definition, state, resumeTour, restartTour, startTour } = useGuidedTour();
  if (!role || !definition) return null;
  const inProgress = state.started && !state.completed;
  const action = () => {
    onActionComplete?.();
  };
  return (
    <div className="guided-tour-help-content">
      <p className="guided-tour-help-intro">
        {TOUR_ROLE_LABELS[role]} walkthrough · version {definition.version} · about {definition.estimatedMinutes} minutes
      </p>
      <ul className="guided-tour-help-summary">
        {definition.helpSummary.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <div className="guided-tour-help-status" role="status">
        {state.completed
          ? "You completed this walkthrough. You can replay it at any time; your account settings are not changed."
          : inProgress
            ? `Walkthrough paused at step ${Math.min(state.last_step + 1, definition.steps.length)} of ${definition.steps.length}.`
            : "Walkthrough not started yet."}
      </div>
      <div className="guided-tour-help-actions">
        {inProgress && (
          <button
            type="button"
            className="guided-tour-button is-primary"
            onClick={() => {
              resumeTour();
              action();
            }}
          >
            Resume walkthrough
          </button>
        )}
        <button
          type="button"
          className={`guided-tour-button ${inProgress ? "is-secondary" : "is-primary"}`}
          onClick={() => {
            if (state.completed || state.started || inProgress) {
              restartTour();
            } else {
              startTour();
            }
            action();
          }}
        >
          {state.completed || state.started ? "Take the platform tour again" : "Take the platform tour"}
        </button>
      </div>
      <p className="guided-tour-help-note">Restarting resets only walkthrough progress. It does not reset your profile, settings or account.</p>
    </div>
  );
}

export default function GuidedTourHelpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => dialogRef.current?.focus({ preventScroll: true }));
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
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
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="guided-tour-welcome-layer guided-tour-help-layer">
      <div className="guided-tour-welcome-backdrop" aria-hidden="true" />
      <div ref={dialogRef} className="guided-tour-welcome guided-tour-help-modal" role="dialog" aria-modal="true" aria-labelledby="guided-tour-help-title" tabIndex={-1}>
        <div className="guided-tour-welcome-top">
          <p className="guided-tour-eyebrow">Help area</p>
          <button type="button" className="guided-tour-icon-button" aria-label="Close help" title="Close" onClick={onClose}>
            <Icon icon={xIcon as never} width={17} height={17} aria-hidden="true" />
          </button>
        </div>
        <h2 id="guided-tour-help-title">Help &amp; walkthrough</h2>
        <TourHelpContent onActionComplete={onClose} />
        <div className="guided-tour-welcome-actions">
          <button type="button" className="guided-tour-button is-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
