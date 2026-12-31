import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import GuidedTourHelpModal from "./GuidedTourHelp";
import GuidedTourOverlay from "./GuidedTourOverlay";
import GuidedTourWelcome from "./GuidedTourWelcome";
import { GuidedTourContext, type GuidedTourContextValue, type TourPhase } from "./GuidedTourContext";
import { dispatchTourEvent, findVisibleTourTarget, prefersReducedMotion, rectOf, sameRect } from "./dom";
import { getTourDefinition } from "./registry";
import type { StoredTourState, TourRole, TourRoute, TourStateUpdate } from "./types";
import {
  TOUR_ACCOUNT_MENU_EVENT,
  TOUR_ADMIN_SETTINGS_EVENT,
  TOUR_MOBILE_NAV_EVENT,
  accountCategoryTourRole,
  emptyTourState,
  normalizeSegments,
} from "./types";
import { fromTourResponse, isNewerTourState, nextTourState, readLocalTourState, writeLocalTourState } from "./tourState";
import type { TourRect } from "./placement";

type TourPatch = Partial<Pick<StoredTourState, "completed" | "dismissed" | "started" | "last_step">>;

function stateToUpdate(version: string, state: StoredTourState): TourStateUpdate {
  return {
    version,
    completed: state.completed,
    dismissed: state.dismissed,
    started: state.started,
    last_step: state.last_step,
  };
}

export default function GuidedTourProvider({ active, children }: { active: boolean; children: ReactNode }) {
  const { session } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const role: TourRole | null = accountCategoryTourRole(session);
  const definition = role ? getTourDefinition(role) : null;
  const userId = session?.user.id ?? null;
  const totalSteps = definition?.steps.length ?? 0;

  const [tourState, setTourState] = useState<StoredTourState>(emptyTourState);
  const stateRef = useRef<StoredTourState>(tourState);
  const [stateLoaded, setStateLoaded] = useState(false);
  const [phase, setPhase] = useState<TourPhase>("idle");
  const phaseRef = useRef<TourPhase>("idle");
  const [stepIndex, setStepIndex] = useState(0);
  const stepIndexRef = useRef(0);
  const [segmentIndex, setSegmentIndex] = useState(0);
  const segmentIndexRef = useRef(0);
  const [targetBox, setTargetBox] = useState<TourRect | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const locationRef = useRef(location.pathname);
  locationRef.current = location.pathname;
  const routeCacheRef = useRef(new Map<string, Promise<string | null>>());
  const welcomeSuppressedRef = useRef(false);

  const updatePhase = useCallback((next: TourPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const applyState = useCallback((next: StoredTourState) => {
    stateRef.current = next;
    setTourState(next);
  }, []);

  const persist = useCallback(
    (patch: TourPatch) => {
      if (!definition || !role || userId === null) return;
      const next = nextTourState(stateRef.current, patch);
      applyState(next);
      writeLocalTourState(userId, role, definition.version, next);
      void api.updateTourState({ version: definition.version, ...patch }).catch(() => undefined);
    },
    [applyState, definition, role, userId],
  );

  const setPosition = useCallback((nextStep: number, nextSegment: number) => {
    stepIndexRef.current = nextStep;
    segmentIndexRef.current = nextSegment;
    setStepIndex(nextStep);
    setSegmentIndex(nextSegment);
    setTargetBox(null);
    setRetryKey((value) => value + 1);
  }, []);

  const closeTransientUi = useCallback(() => {
    dispatchTourEvent(TOUR_MOBILE_NAV_EVENT, false);
    dispatchTourEvent(TOUR_ACCOUNT_MENU_EVENT, false);
    dispatchTourEvent(TOUR_ADMIN_SETTINGS_EVENT, false);
  }, []);

  // Load server state, merge with a newer local fallback, and reset on account changes.
  useEffect(() => {
    if (!active || !role || !definition || userId === null) {
      setStateLoaded(false);
      return undefined;
    }
    routeCacheRef.current.clear();
    welcomeSuppressedRef.current = false;
    let cancelled = false;
    setStateLoaded(false);
    const version = definition.version;
    const local = readLocalTourState(userId, role, version);
    void (async () => {
      let backendState: StoredTourState | null = null;
      try {
        backendState = fromTourResponse(await api.getTourState(version));
      } catch {
        backendState = null;
      }
      if (cancelled) return;
      let chosen = local ?? emptyTourState();
      if (backendState) {
        if (local && isNewerTourState(local, backendState)) {
          chosen = local;
          void api.updateTourState(stateToUpdate(version, local)).catch(() => undefined);
        } else {
          chosen = backendState;
          writeLocalTourState(userId, role, version, backendState);
        }
      }
      applyState(chosen);
      stateRef.current = chosen;
      setStateLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, role, userId, definition, applyState]);

  useEffect(() => {
    if (active) return;
    phaseRef.current = "idle";
    setPhase("idle");
    setTargetBox(null);
    setBusy(false);
    setHelpOpen(false);
  }, [active]);

  // Show the welcome modal once, after auth/reveal and after the first dashboard target exists.
  const firstStepTarget = useMemo(() => {
    if (!definition || definition.steps.length === 0) return "";
    return normalizeSegments(definition.steps[0])[0]?.target ?? "";
  }, [definition]);

  useEffect(() => {
    if (!active || !stateLoaded || !definition || !role || helpOpen) return undefined;
    if (phaseRef.current !== "idle" || welcomeSuppressedRef.current) return undefined;
    const current = stateRef.current;
    if (current.completed || current.dismissed || current.started || current.last_step > 0) return undefined;
    const homeRoute = role === "admin" ? "/admin" : "/";
    if (location.pathname !== homeRoute) return undefined;

    let cancelled = false;
    let timer = 0;
    const startedAt = Date.now();
    const check = () => {
      if (cancelled || phaseRef.current !== "idle") return;
      if (firstStepTarget && findVisibleTourTarget(firstStepTarget)) {
        updatePhase("welcome");
        return;
      }
      if (Date.now() - startedAt > 30000) return;
      timer = window.setTimeout(check, 200);
    };
    timer = window.setTimeout(check, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [active, stateLoaded, definition, role, location.pathname, helpOpen, firstStepTarget, updatePhase]);

  const finishTour = useCallback(() => {
    if (!definition) return;
    persist({
      completed: true,
      dismissed: false,
      started: true,
      last_step: Math.max(0, definition.steps.length - 1),
    });
    setTargetBox(null);
    setBusy(false);
    updatePhase("idle");
    closeTransientUi();
  }, [closeTransientUi, definition, persist, updatePhase]);

  const skipTour = useCallback(() => {
    if (!definition) return;
    persist({
      started: true,
      dismissed: true,
      completed: false,
      last_step: Math.max(0, stepIndexRef.current),
    });
    setTargetBox(null);
    setBusy(false);
    updatePhase("idle");
    closeTransientUi();
  }, [closeTransientUi, definition, persist, updatePhase]);

  const dismissWelcome = useCallback(() => {
    persist({ started: false, dismissed: true, last_step: 0 });
    updatePhase("idle");
    closeTransientUi();
  }, [closeTransientUi, persist, updatePhase]);

  const startTour = useCallback(() => {
    if (!definition) return;
    persist({ started: true, dismissed: false, completed: false, last_step: 0 });
    setPosition(0, 0);
    updatePhase("tour");
    setHelpOpen(false);
    closeTransientUi();
  }, [closeTransientUi, definition, persist, setPosition, updatePhase]);

  const resumeTour = useCallback(() => {
    if (!definition) return;
    const total = definition.steps.length;
    const nextStep = Math.min(Math.max(stateRef.current.last_step, 0), Math.max(total - 1, 0));
    persist({ started: true, dismissed: false });
    setPosition(nextStep, 0);
    updatePhase("tour");
    setHelpOpen(false);
    closeTransientUi();
  }, [closeTransientUi, definition, persist, setPosition, updatePhase]);

  const restartTour = useCallback(() => {
    if (!definition) return;
    persist({ started: true, dismissed: false, completed: false, last_step: 0 });
    setPosition(0, 0);
    updatePhase("tour");
    setHelpOpen(false);
    closeTransientUi();
  }, [closeTransientUi, definition, persist, setPosition, updatePhase]);

  const openHelp = useCallback(() => {
    if (phaseRef.current === "tour") return;
    welcomeSuppressedRef.current = true;
    setHelpOpen(true);
  }, []);

  const closeHelp = useCallback(() => setHelpOpen(false), []);

  const currentStep = definition ? definition.steps[Math.min(stepIndex, definition.steps.length - 1)] : undefined;
  const currentSegments = currentStep ? normalizeSegments(currentStep) : [];
  const currentSegment = currentSegments[Math.min(segmentIndex, Math.max(currentSegments.length - 1, 0))];

  // Resolve the route, navigate with React Router, then wait for the target and track it.
  useEffect(() => {
    if (phase !== "tour" || !active || !definition) return undefined;
    const steps = definition.steps;
    const stepIdx = Math.min(stepIndex, steps.length - 1);
    const step = steps[stepIdx];
    if (!step) return undefined;
    const segments = normalizeSegments(step);
    const segIdx = Math.min(segmentIndex, segments.length - 1);
    const segment = segments[segIdx];
    if (!segment) return undefined;

    let cancelled = false;
    let retryTimer = 0;
    let raf = 0;
    setTargetBox(null);
    setBusy(true);

    const resolveRoute = (route?: TourRoute): Promise<string | null> => {
      if (!route) return Promise.resolve(locationRef.current);
      if (route === "first-challenge" || route === "workspace") {
        const cached = routeCacheRef.current.get(route);
        if (cached) return cached;
        const promise =
          route === "first-challenge"
            ? api
                .getChallenges()
                .then((data) => (data.challenges && data.challenges.length > 0 ? `/challenges/${data.challenges[0].id}` : null))
                .catch(() => null)
            : api
                .getDashboard()
                .then((data) => (data.event && data.event.slug ? `/events/${encodeURIComponent(data.event.slug)}/workspace` : null))
                .catch(() => null);
        routeCacheRef.current.set(route, promise);
        return promise;
      }
      return Promise.resolve(route);
    };

    const skipUnavailable = () => {
      if (cancelled) return;
      if (segIdx < segments.length - 1) {
        setPosition(stepIdx, segIdx + 1);
        return;
      }
      if (stepIdx < steps.length - 1) {
        persist({ started: true, dismissed: false, last_step: stepIdx + 1 });
        setPosition(stepIdx + 1, 0);
        return;
      }
      finishTour();
    };

    const checkTarget = () => {
      if (cancelled) return;
      if (segment.openMobileNav && window.innerWidth <= 1023) {
        dispatchTourEvent(TOUR_MOBILE_NAV_EVENT, true);
      }
      if (segment.openAccountMenu) {
        dispatchTourEvent(TOUR_ACCOUNT_MENU_EVENT, true);
      }
      if (segment.openAdminSettings) {
        dispatchTourEvent(TOUR_ADMIN_SETTINGS_EVENT, true);
      }
      const element = findVisibleTourTarget(segment.target);
      if (!element) {
        if (Date.now() - targetStartedAt > 8000) {
          skipUnavailable();
          return;
        }
        retryTimer = window.setTimeout(checkTarget, 140);
        return;
      }
      const initial = rectOf(element);
      setTargetBox(initial);
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const mobile = viewportWidth < 760;
      const needsScroll =
        initial.top < 8 ||
        initial.top + initial.height > viewportHeight - (mobile ? viewportHeight * 0.5 : 8) ||
        initial.left < 8 ||
        initial.left + initial.width > viewportWidth - 8;
      if (needsScroll && !segment.openAccountMenu && typeof element.scrollIntoView === "function") {
        try {
          element.scrollIntoView({
            behavior: prefersReducedMotion() ? "auto" : "smooth",
            block: "center",
            inline: "nearest",
          });
        } catch {
          // Older browsers may not accept the options object.
        }
      }
      setBusy(false);
      const tick = () => {
        if (cancelled) return;
        const current = findVisibleTourTarget(segment.target);
        if (!current) {
          setTargetBox(null);
          setBusy(true);
          setRetryKey((value) => value + 1);
          return;
        }
        const nextRect = rectOf(current);
        setTargetBox((previous) => (sameRect(previous, nextRect) ? previous : nextRect));
        raf = window.requestAnimationFrame(tick);
      };
      raf = window.requestAnimationFrame(tick);
    };

    const targetStartedAt = Date.now();
    void (async () => {
      let resolved: string | null;
      try {
        resolved = await resolveRoute(segment.route);
      } catch {
        resolved = null;
      }
      if (cancelled) return;
      if (resolved === null) {
        skipUnavailable();
        return;
      }
      if (resolved !== locationRef.current) {
        navigate(resolved);
        return;
      }
      checkTarget();
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(retryTimer);
      window.cancelAnimationFrame(raf);
      if (segment.openMobileNav) dispatchTourEvent(TOUR_MOBILE_NAV_EVENT, false);
      if (segment.openAccountMenu) dispatchTourEvent(TOUR_ACCOUNT_MENU_EVENT, false);
      if (segment.openAdminSettings) dispatchTourEvent(TOUR_ADMIN_SETTINGS_EVENT, false);
    };
  }, [phase, active, definition, location.pathname, stepIndex, segmentIndex, retryKey, navigate, persist, setPosition, finishTour]);

  const handleNext = useCallback(() => {
    if (phaseRef.current !== "tour" || !definition) return;
    const steps = definition.steps;
    const stepIdx = Math.min(stepIndexRef.current, steps.length - 1);
    const segments = normalizeSegments(steps[stepIdx]);
    const segIdx = Math.min(segmentIndexRef.current, segments.length - 1);
    if (segIdx < segments.length - 1) {
      setPosition(stepIdx, segIdx + 1);
      return;
    }
    if (stepIdx < steps.length - 1) {
      persist({ started: true, dismissed: false, last_step: stepIdx + 1 });
      setPosition(stepIdx + 1, 0);
      return;
    }
    finishTour();
  }, [definition, finishTour, persist, setPosition]);

  const handleBack = useCallback(() => {
    if (phaseRef.current !== "tour" || !definition) return;
    const steps = definition.steps;
    const stepIdx = Math.min(stepIndexRef.current, steps.length - 1);
    const segments = normalizeSegments(steps[stepIdx]);
    const segIdx = Math.min(segmentIndexRef.current, segments.length - 1);
    if (segIdx > 0) {
      setPosition(stepIdx, segIdx - 1);
      return;
    }
    if (stepIdx > 0) {
      const previousStep = stepIdx - 1;
      const previousSegments = normalizeSegments(steps[previousStep]);
      persist({ started: true, dismissed: false, last_step: previousStep });
      setPosition(previousStep, previousSegments.length - 1);
    }
  }, [definition, persist, setPosition]);

  const contextValue = useMemo<GuidedTourContextValue>(
    () => ({
      role,
      definition,
      state: tourState,
      phase,
      helpOpen,
      startTour,
      resumeTour,
      restartTour,
      dismissWelcome,
      openHelp,
      closeHelp,
    }),
    [role, definition, tourState, phase, helpOpen, startTour, resumeTour, restartTour, dismissWelcome, openHelp, closeHelp],
  );

  const stepIdx = currentStep ? Math.min(stepIndex, definition!.steps.length - 1) : 0;
  const segIdx = Math.min(segmentIndex, Math.max(currentSegments.length - 1, 0));
  const isFirst = stepIdx === 0 && segIdx === 0;
  const isLast = Boolean(definition) && stepIdx === totalSteps - 1 && segIdx === currentSegments.length - 1;
  const isLastOfStep = segIdx === Math.max(currentSegments.length - 1, 0);
  const tooltipTitle = currentSegment?.title ?? currentStep?.title ?? "";
  const tooltipBody = currentSegment?.body ?? currentStep?.body ?? "";
  const tooltipInstruction = currentSegment?.instruction ?? currentStep?.instruction;

  return (
    <GuidedTourContext.Provider value={contextValue}>
      {children}
      {active && phase === "welcome" && definition && (
        <GuidedTourWelcome definition={definition} onStart={startTour} onLater={dismissWelcome} />
      )}
      {active && phase === "tour" && definition && currentStep && currentSegment && targetBox && (
        <GuidedTourOverlay
          stepKey={`${definition.role}:${stepIdx}:${segIdx}`}
          stepNumber={stepIdx + 1}
          totalSteps={totalSteps}
          title={tooltipTitle}
          body={tooltipBody}
          instruction={tooltipInstruction}
          finish={currentStep.finish}
          targetRect={targetBox}
          isFirst={isFirst}
          isLast={isLast}
          isLastOfStep={isLastOfStep}
          busy={busy}
          onBack={handleBack}
          onNext={handleNext}
          onClose={skipTour}
          onSkip={skipTour}
        />
      )}
      {active && role && definition && <GuidedTourHelpModal open={helpOpen} onClose={closeHelp} />}
    </GuidedTourContext.Provider>
  );
}
