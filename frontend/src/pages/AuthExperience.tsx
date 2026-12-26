import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { AuthBrand, DIGITAL_CLUB_URL } from "../components/Layout";
import LoginForm from "./LoginPage";
import RegisterForm from "./RegisterPage";

type AuthMode = "login" | "register";
type AuthTransition = { from: AuthMode; to: AuthMode };

const TRANSITION_MS = 760;

function modeFromPath(pathname: string): AuthMode {
  return pathname === "/register" ? "register" : "login";
}

function AuthPage({ mode }: { mode: AuthMode }) {
  const isRegister = mode === "register";
  const label = isRegister ? "Register" : "Login";

  return (
    <div
      className={`ctf-auth ctf-auth-page is-${mode}`}
      data-mode={mode}
      data-route-page={label}
    >
      <AuthBrand />

      <main className="ctf-auth-panel" aria-label={label}>
        <div className="ctf-auth-panel-inner">
          <div className="ctf-auth-utility">
            <a href={DIGITAL_CLUB_URL} className="ctf-auth-back">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.5 3.5 5 8l4.5 4.5" />
              </svg>
              Digital Club website
            </a>
          </div>

          <div className={`ctf-auth-form-wrap${isRegister ? " wide" : ""}`}>
            <header className="ctf-auth-head">
              <h1>{isRegister ? "Create account" : "Welcome back"}</h1>
            </header>
            <div className="ctf-auth-body">{isRegister ? <RegisterForm /> : <LoginForm />}</div>
          </div>
        </div>
      </main>
    </div>
  );
}

export default function AuthExperience() {
  const { pathname } = useLocation();
  const mode = modeFromPath(pathname);
  const currentModeRef = useRef<AuthMode>(mode);
  const timerRef = useRef<number | null>(null);
  const [transition, setTransition] = useState<AuthTransition | null>(null);

  useLayoutEffect(() => {
    if (mode === currentModeRef.current) return;
    const from = currentModeRef.current;
    currentModeRef.current = mode;

    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setTransition(null);
      return;
    }

    setTransition({ from, to: mode });
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setTransition(null);
    }, TRANSITION_MS);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [mode]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  if (transition) {
    return (
      <>
        <div className="ctf-auth-transition-placeholder" aria-hidden="true" />
        <div
          className="ctf-auth-transition"
          data-from={transition.from}
          data-to={transition.to}
          aria-hidden="true"
        >
          <div className="ctf-auth-layer ctf-auth-transition-out" inert>
            <AuthPage mode={transition.from} />
          </div>
          <div className="ctf-auth-layer ctf-auth-transition-in" inert>
            <AuthPage mode={transition.to} />
          </div>
        </div>
      </>
    );
  }

  return <AuthPage mode={mode} />;
}
