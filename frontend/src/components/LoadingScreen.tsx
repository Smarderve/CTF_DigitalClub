import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  DIGITAL_CLUB_LOGO_HEIGHT,
  DIGITAL_CLUB_LOGO_TRANSPARENT,
  DIGITAL_CLUB_LOGO_WIDTH,
} from "../brand";
import { prefersReducedMotion } from "./transitionTiming";

export const BOOT_SLOW_MS = 9000;
export const BOOT_STALLED_MS = 22000;
export const BOOT_EXIT_MS = 560;

type Tone = "green" | "blue";

type CircuitPath = {
  d: string;
  tone: Tone;
  delay: number;
  pulseDuration: number;
  pulse?: boolean;
};

// A small set of circuit traces that lead the eye toward the logo instead of
// filling the screen. Four traces are enough to keep the security identity.
const CIRCUIT_PATHS: CircuitPath[] = [
  { d: "M -40 330 H 250 L 330 250 H 520", tone: "green", delay: 0, pulseDuration: 8.6, pulse: true },
  { d: "M -40 620 H 270 L 350 700 H 520", tone: "blue", delay: 110, pulseDuration: 10.4 },
  { d: "M 1480 295 H 1190 L 1110 215 H 920", tone: "blue", delay: 60, pulseDuration: 9.4 },
  { d: "M 1480 625 H 1160 L 1080 705 H 920", tone: "green", delay: 170, pulseDuration: 11.2, pulse: true },
];

const CIRCUIT_NODES: Array<{ x: number; y: number; tone: Tone; delay: number }> = [
  { x: 520, y: 250, tone: "green", delay: 420 },
  { x: 520, y: 700, tone: "blue", delay: 560 },
  { x: 920, y: 215, tone: "blue", delay: 500 },
  { x: 920, y: 705, tone: "green", delay: 640 },
];

function cssVars(vars: Record<string, string>): CSSProperties {
  return vars as CSSProperties;
}

export type LoadingScreenProps = {
  ready?: boolean;
  onExited?: () => void;
  onRetry?: () => void;
};

export default function LoadingScreen({ ready = false, onExited, onRetry }: LoadingScreenProps) {
  const [reduced] = useState(prefersReducedMotion);
  const [leaving, setLeaving] = useState(false);
  const [slow, setSlow] = useState(false);
  const [stalled, setStalled] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const onExitedRef = useRef(onExited);
  onExitedRef.current = onExited;

  useEffect(() => {
    if (!ready) {
      setLeaving(false);
      return undefined;
    }
    setLeaving(true);
    const timer = window.setTimeout(() => onExitedRef.current?.(), reduced ? 0 : BOOT_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [ready, reduced]);

  useEffect(() => {
    if (ready) return undefined;
    setSlow(false);
    setStalled(false);
    const slowTimer = window.setTimeout(() => setSlow(true), BOOT_SLOW_MS);
    const stalledTimer = window.setTimeout(() => setStalled(true), BOOT_STALLED_MS);
    return () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(stalledTimer);
    };
  }, [attempt, ready]);

  function handleRetry() {
    setAttempt((value) => value + 1);
    setSlow(false);
    setStalled(false);
    onRetry?.();
  }

  const statusText = stalled
    ? "Connection is taking longer than expected"
    : slow
      ? "Still checking your session…"
      : "Checking your session…";

  return (
    <div
      className={`ctf-boot${leaving ? " is-leaving" : ""}${reduced ? " is-reduced" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="Loading KIUT Cyber Competition"
      aria-busy={!ready}
      data-phase={leaving ? "leaving" : "active"}
      data-reduced={reduced ? "true" : "false"}
    >
      <div className="ctf-boot-environment" aria-hidden="true">
        <span className="ctf-boot-grid" />
        <svg
          className="ctf-boot-circuits"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          <defs>
            <linearGradient id="ctf-boot-stroke-green" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#06AC6A" stopOpacity="0.16" />
              <stop offset="0.55" stopColor="#06AC6A" stopOpacity="0.62" />
              <stop offset="1" stopColor="#13A9E3" stopOpacity="0.22" />
            </linearGradient>
            <linearGradient id="ctf-boot-stroke-blue" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#13A9E3" stopOpacity="0.16" />
              <stop offset="0.55" stopColor="#13A9E3" stopOpacity="0.58" />
              <stop offset="1" stopColor="#06AC6A" stopOpacity="0.22" />
            </linearGradient>
          </defs>

          <g fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            {CIRCUIT_PATHS.map((item) => (
              <path
                key={`base-${item.d}`}
                className={`ctf-boot-circuit is-${item.tone}`}
                d={item.d}
                pathLength={1}
                stroke={`url(#ctf-boot-stroke-${item.tone})`}
                style={cssVars({ "--boot-delay": `${item.delay}ms` })}
              />
            ))}
          </g>

          {!reduced && (
            <g fill="none" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              {CIRCUIT_PATHS.filter((item) => item.pulse).map((item) => (
                <path
                  key={`pulse-${item.d}`}
                  className={`ctf-boot-pulse is-${item.tone}`}
                  d={item.d}
                  pathLength={1}
                  stroke={item.tone === "green" ? "#06AC6A" : "#13A9E3"}
                  style={cssVars({
                    "--boot-delay": `${item.delay}ms`,
                    "--boot-pulse-duration": `${item.pulseDuration}s`,
                  })}
                />
              ))}
            </g>
          )}

          <g className="ctf-boot-nodes">
            {CIRCUIT_NODES.map((node) => (
              <g key={`${node.x}-${node.y}`} transform={`translate(${node.x} ${node.y})`}>
                <circle
                  className={`ctf-boot-node is-${node.tone}`}
                  r="5"
                  fill={node.tone === "green" ? "#06AC6A" : "#13A9E3"}
                  style={cssVars({ "--boot-node-delay": `${node.delay}ms` })}
                />
                <circle
                  className={`ctf-boot-node-core is-${node.tone}`}
                  r="1.8"
                  fill="#FFFFFF"
                  style={cssVars({ "--boot-node-delay": `${node.delay}ms` })}
                />
              </g>
            ))}
          </g>
        </svg>
      </div>

      <div className="ctf-boot-stage">
        <div className="ctf-boot-mark">
          <span className="ctf-boot-glow" aria-hidden="true" />
          <div className="ctf-boot-ring" aria-hidden="true">
            <svg className="ctf-boot-ring-svg" viewBox="0 0 400 400" focusable="false">
              <defs>
                <linearGradient id="ctf-boot-ring-stroke" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#06AC6A" stopOpacity="0.85" />
                  <stop offset="1" stopColor="#13A9E3" stopOpacity="0.25" />
                </linearGradient>
              </defs>
              <circle className="ctf-boot-ring-guide" cx="200" cy="200" r="176" stroke="#13A9E3" strokeOpacity="0.12" />
              <circle
                className="ctf-boot-ring-arc"
                cx="200"
                cy="200"
                r="176"
                pathLength={1}
                stroke="url(#ctf-boot-ring-stroke)"
              />
            </svg>
          </div>

          <div className="ctf-boot-logo">
            <img
              src={DIGITAL_CLUB_LOGO_TRANSPARENT}
              alt="KIUT Digital Club"
              width={DIGITAL_CLUB_LOGO_WIDTH}
              height={DIGITAL_CLUB_LOGO_HEIGHT}
              draggable={false}
            />
          </div>
        </div>

        <div className="ctf-boot-status">
          <div className="ctf-boot-status-line">
            <span className="ctf-boot-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span>{statusText}</span>
          </div>
          {stalled && (
            <div className="ctf-boot-recovery">
              <p>
                Check your connection. The workspace opens as soon as the server responds.
              </p>
              {onRetry && (
                <button type="button" className="button button-secondary ctf-boot-retry" onClick={handleRetry}>
                  Try again
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
