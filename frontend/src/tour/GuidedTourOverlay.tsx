import { useEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import GuidedTourTooltip from "./GuidedTourTooltip";
import { computeTooltipPlacement, type TooltipPlacement, type TooltipSize, type TourRect } from "./placement";
import { isTypingTarget, prefersReducedMotion, trapFocus } from "./dom";
import type { TourFinish } from "./types";

interface GuidedTourOverlayProps {
  stepKey: string;
  stepNumber: number;
  totalSteps: number;
  title: string;
  body: string;
  instruction?: string;
  finish?: TourFinish;
  targetRect: TourRect;
  isFirst: boolean;
  isLast: boolean;
  isLastOfStep: boolean;
  busy: boolean;
  onBack: () => void;
  onNext: () => void;
  onClose: () => void;
  onSkip: () => void;
}

const SPOTLIGHT_PAD = 6;

export default function GuidedTourOverlay({
  stepKey,
  stepNumber,
  totalSteps,
  title,
  body,
  instruction,
  finish,
  targetRect,
  isFirst,
  isLast,
  isLastOfStep,
  busy,
  onBack,
  onNext,
  onClose,
  onSkip,
}: GuidedTourOverlayProps) {
  const tooltipRef = useRef<HTMLElement | null>(null);
  const handlersRef = useRef({ onBack, onNext, onClose, onSkip });
  const [tooltipSize, setTooltipSize] = useState<TooltipSize>({ width: 360, height: 250 });
  const [viewport, setViewport] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }));

  useEffect(() => {
    handlersRef.current = { onBack, onNext, onClose, onSkip };
  }, [onBack, onNext, onClose, onSkip]);

  useEffect(() => {
    const node = tooltipRef.current;
    if (!node) return undefined;
    const measure = () => {
      const rect = node.getBoundingClientRect();
      setTooltipSize((previous) =>
        Math.abs(previous.width - rect.width) < 1 && Math.abs(previous.height - rect.height) < 1
          ? previous
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(node);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [stepKey]);

  useEffect(() => {
    const onResize = () => setViewport({ width: window.innerWidth, height: window.innerHeight });
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const handlers = handlersRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        handlers.onClose();
      } else if (event.key === "ArrowRight" && !isTypingTarget(event.target)) {
        event.preventDefault();
        handlers.onNext();
      } else if (event.key === "ArrowLeft" && !isTypingTarget(event.target)) {
        event.preventDefault();
        handlers.onBack();
      } else if (event.key === "Tab") {
        trapFocus(event, tooltipRef.current);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => tooltipRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [stepKey]);

  const placement: TooltipPlacement = computeTooltipPlacement(targetRect, viewport, tooltipSize, {
    mobile: viewport.width < 760,
  });
  const reducedMotion = prefersReducedMotion();
  const style: CSSProperties = {
    top: `${placement.top}px`,
    left: `${placement.left}px`,
    width: `${placement.width}px`,
    maxHeight: placement.maxHeight ? `${placement.maxHeight}px` : undefined,
  };

  const spotlightStyle: CSSProperties = {
    top: `${Math.max(0, targetRect.top - SPOTLIGHT_PAD)}px`,
    left: `${Math.max(0, targetRect.left - SPOTLIGHT_PAD)}px`,
    width: `${Math.max(0, targetRect.width + SPOTLIGHT_PAD * 2)}px`,
    height: `${Math.max(0, targetRect.height + SPOTLIGHT_PAD * 2)}px`,
    transition: reducedMotion ? "none" : undefined,
  };

  return createPortal(
    <div className={`guided-tour-root${reducedMotion ? " is-reduced-motion" : ""} placement-${placement.placement}`} data-tour-overlay>
      <div className="guided-tour-scrim" aria-hidden="true" data-tour-scrim />
      <div className="guided-tour-spotlight" style={spotlightStyle} aria-hidden="true" data-tour-spotlight />
      <GuidedTourTooltip
        tooltipRef={tooltipRef}
        style={style}
        stepNumber={stepNumber}
        totalSteps={totalSteps}
        title={title}
        body={body}
        instruction={instruction}
        finish={finish}
        isFirst={isFirst}
        isLast={isLast}
        isLastOfStep={isLastOfStep}
        busy={busy}
        onBack={onBack}
        onNext={onNext}
        onClose={onClose}
        onSkip={onSkip}
      />
    </div>,
    document.body,
  );
}
