import { useCallback, useEffect, useLayoutEffect, useState } from "react";

export interface TourStep {
  target: string;
  title: string;
  body: string;
}

interface TourProps {
  steps: TourStep[];
  onFinish: () => void;
  onSkip: () => void;
  busy?: boolean;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

export default function OnboardingTour({ steps, onFinish, onSkip, busy = false }: TourProps) {
  const [index, setIndex] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });

  const step = steps[Math.min(index, steps.length - 1)];

  const measure = useCallback(() => {
    if (!step) return;
    const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!element) {
      setBox(null);
      return;
    }
    const rect = element.getBoundingClientRect();
    setBox({
      top: Math.max(8, rect.top),
      left: Math.max(8, rect.left),
      width: Math.max(1, rect.width),
      height: Math.max(1, rect.height),
    });
  }, [step]);

  useEffect(() => {
    if (!step) return;
    const element = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (element && typeof element.scrollIntoView === "function") {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    const timer = window.setTimeout(measure, 80);
    setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure, step]);

  useLayoutEffect(() => {
    measure();
  }, [index, measure]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onSkip();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onSkip]);

  if (!step) return null;

  const isLast = index >= steps.length - 1;
  const tooltipWidth = Math.min(360, Math.max(260, viewport.width - 24));
  let tooltipStyle: React.CSSProperties = {};
  if (box && viewport.width >= 640) {
    const below = box.top + box.height + 16;
    const placeBelow = below + 220 < viewport.height;
    tooltipStyle = {
      top: placeBelow ? below : Math.max(12, box.top - 236),
      left: Math.min(Math.max(12, box.left), Math.max(12, viewport.width - tooltipWidth - 12)),
      width: tooltipWidth,
    };
  }

  return (
    <div className="tour-root" role="dialog" aria-modal="true" aria-label="Dashboard onboarding tour">
      <div
        className="tour-spotlight"
        style={
          box
            ? {
                top: box.top - 6,
                left: box.left - 6,
                width: box.width + 12,
                height: box.height + 12,
              }
            : undefined
        }
        aria-hidden="true"
      />
      <div className={`tour-tooltip${box ? "" : " tour-tooltip-centered"}`} style={box ? tooltipStyle : undefined}>
        <p className="eyebrow">
          Step {index + 1} of {steps.length}
        </p>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="tour-actions">
          <button type="button" className="button button-small button-secondary" onClick={onSkip} disabled={busy}>
            Skip
          </button>
          <span className="tour-nav">
            <button
              type="button"
              className="button button-small button-secondary"
              onClick={() => setIndex((value) => Math.max(0, value - 1))}
              disabled={index === 0 || busy}
            >
              Back
            </button>
            {isLast ? (
              <button type="button" className="button button-small" onClick={onFinish} disabled={busy}>
                {busy ? "Saving…" : "Finish"}
              </button>
            ) : (
              <button
                type="button"
                className="button button-small"
                onClick={() => setIndex((value) => Math.min(steps.length - 1, value + 1))}
                disabled={busy}
              >
                Next
              </button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
