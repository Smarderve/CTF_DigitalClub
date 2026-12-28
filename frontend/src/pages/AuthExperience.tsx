import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useOutlet } from "react-router-dom";
import { AuthBrand, DIGITAL_CLUB_URL } from "../components/Layout";
import AuthIntro, { AUTH_INTRO_STORAGE_KEY, AUTH_INTRO_TOTAL_MS } from "../components/AuthIntro";
import { AUTH_RETURN_MS, consumeLogoutReturn } from "../components/transitionTiming";

type AuthMode = "login" | "register";

type RouteSnapshot = {
  mode: AuthMode;
  key: string;
  outlet: ReactNode;
};

type AuthTransition = {
  from: AuthMode;
  to: AuthMode;
  oldKey: string;
  oldOutlet: ReactNode;
  duration: number;
};

export const AUTH_EXCHANGE_MS = 760;

function modeFromPath(pathname: string): AuthMode {
  return pathname === "/register" ? "register" : "login";
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function shouldStartIntro(mode: AuthMode): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.sessionStorage.getItem(AUTH_INTRO_STORAGE_KEY) === "1") return false;
    window.sessionStorage.setItem(AUTH_INTRO_STORAGE_KEY, "1");
  } catch {
    return false;
  }
  if (mode !== "login") return false;
  return !prefersReducedMotion();
}

export default function AuthExperience() {
  const location = useLocation();
  const outlet = useOutlet();
  const mode = modeFromPath(location.pathname);

  const [snapshot, setSnapshot] = useState<RouteSnapshot>(() => ({
    mode,
    key: location.key,
    outlet,
  }));
  const [transition, setTransition] = useState<AuthTransition | null>(null);
  const [returning, setReturning] = useState(() => consumeLogoutReturn());
  const [introActive, setIntroActive] = useState(() => !returning && shouldStartIntro(mode));
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!returning) return;
    const timer = window.setTimeout(() => setReturning(false), AUTH_RETURN_MS);
    return () => window.clearTimeout(timer);
  }, [returning]);

  if (snapshot.mode !== mode) {
    const previous = snapshot;
    setSnapshot({ mode, key: location.key, outlet });
    if (prefersReducedMotion()) {
      setTransition(null);
    } else {
      setTransition({
        from: previous.mode,
        to: mode,
        oldKey: previous.key,
        oldOutlet: previous.outlet,
        duration: AUTH_EXCHANGE_MS,
      });
    }
  }

  useEffect(() => {
    if (!transition) return;
    const timer = window.setTimeout(() => setTransition(null), transition.duration);
    return () => window.clearTimeout(timer);
  }, [transition]);

  useEffect(() => {
    if (!introActive) return;
    const timer = window.setTimeout(() => setIntroActive(false), AUTH_INTRO_TOTAL_MS);
    return () => window.clearTimeout(timer);
  }, [introActive]);

  useLayoutEffect(() => {
    if (panelRef.current) panelRef.current.scrollTop = 0;
  }, [location.key, mode]);

  const isRegister = mode === "register";
  const label = isRegister ? "Register" : "Login";
  const isMorphing = transition !== null;

  return (
    <>
      <div
        className={`ctf-auth ctf-auth-page is-${mode}${isMorphing ? " is-morphing" : ""}${returning ? " is-returning" : ""}`}
        data-mode={mode}
        data-route-page={label}
        data-transition={transition ? `${transition.from}-to-${transition.to}` : undefined}
        inert={introActive ? true : undefined}
      >
        <AuthBrand />

        <main className="ctf-auth-panel" aria-label={label} ref={panelRef}>
          <div className="ctf-auth-panel-inner">
            <div className="ctf-auth-utility">
              <a href={DIGITAL_CLUB_URL} className="ctf-auth-back">
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M9.5 3.5 5 8l4.5 4.5" />
                </svg>
                Digital Club website
              </a>
            </div>

            <div className="ctf-auth-content-stage">
              {transition ? (
                <div
                  key={transition.oldKey}
                  className="ctf-auth-content-layer is-leaving"
                  aria-hidden="true"
                  inert
                >
                  {transition.oldOutlet}
                </div>
              ) : null}
              <div key={location.key} className="ctf-auth-content-layer is-entering">
                {outlet}
              </div>
            </div>
          </div>
        </main>
      </div>

      {introActive ? <AuthIntro /> : null}
    </>
  );
}
