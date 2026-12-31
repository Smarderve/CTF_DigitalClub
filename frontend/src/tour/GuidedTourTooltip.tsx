import type { CSSProperties, RefObject } from "react";
import { Icon } from "@iconify/react";
import xIcon from "@iconify-icons/lucide/x";
import GuidedTourProgress from "./GuidedTourProgress";
import type { TourFinish } from "./types";

interface GuidedTourTooltipProps {
  tooltipRef: RefObject<HTMLElement | null>;
  style: CSSProperties | undefined;
  stepNumber: number;
  totalSteps: number;
  title: string;
  body: string;
  instruction?: string;
  finish?: TourFinish;
  isFirst: boolean;
  isLast: boolean;
  isLastOfStep: boolean;
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
  onSkip: () => void;
}

export default function GuidedTourTooltip({
  tooltipRef,
  style,
  stepNumber,
  totalSteps,
  title,
  body,
  instruction,
  finish,
  isFirst,
  isLast,
  isLastOfStep,
  busy,
  onBack,
  onNext,
  onClose,
  onSkip,
}: GuidedTourTooltipProps) {
  const stepLabel = `Step ${String(stepNumber).padStart(2, "0")} of ${String(totalSteps).padStart(2, "0")}`;
  return (
    <section
      ref={tooltipRef}
      className="guided-tour-tooltip"
      role="dialog"
      aria-modal="true"
      aria-labelledby="guided-tour-title"
      tabIndex={-1}
      style={style}
    >
      <div className="guided-tour-tooltip-head">
        <span className="guided-tour-step-label">{stepLabel}</span>
        <button type="button" className="guided-tour-icon-button" aria-label="Close walkthrough" title="Close walkthrough" onClick={onClose}>
          <Icon icon={xIcon as never} width={16} height={16} aria-hidden="true" />
        </button>
      </div>
      <GuidedTourProgress current={stepNumber} total={totalSteps} />
      <h2 id="guided-tour-title" className="guided-tour-title">
        {title}
      </h2>
      {body && <p className="guided-tour-body">{body}</p>}
      {instruction && (
        <p className="guided-tour-instruction">
          <strong>Try this:</strong> {instruction}
        </p>
      )}
      {finish && isLast && (
        <div className="guided-tour-finish" role="status">
          <strong>{finish.title}</strong>
          <p>{finish.body}</p>
        </div>
      )}
      <div className="guided-tour-actions">
        <button type="button" className="guided-tour-skip" onClick={onSkip}>
          Skip tour
        </button>
        <div className="guided-tour-nav">
          <button type="button" className="guided-tour-button is-secondary" onClick={onBack} disabled={isFirst || busy}>
            Back
          </button>
          <button type="button" className="guided-tour-button is-primary" onClick={onNext} disabled={busy}>
            {isLast && finish ? "Finish walkthrough" : isLastOfStep ? "Next" : "Next"}
          </button>
        </div>
      </div>
    </section>
  );
}
