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
  packet?: boolean;
};

const CIRCUIT_PATHS: CircuitPath[] = [
  { d: "M -40 180 H 220 L 300 260 H 470 L 540 330 H 620", tone: "green", delay: 0, pulseDuration: 5.8, packet: true },
  { d: "M -40 420 H 150 V 330 H 300 L 370 260 H 500", tone: "blue", delay: 90, pulseDuration: 6.6 },
  { d: "M -40 690 H 230 L 310 610 H 470 L 560 520 H 640", tone: "green", delay: 140, pulseDuration: 7.2, packet: true },
  { d: "M -40 860 H 320 V 760 H 520 L 590 690 H 700", tone: "blue", delay: 210, pulseDuration: 6.1 },
  { d: "M 280 -40 V 110 H 400 L 470 180 H 610 L 680 250", tone: "blue", delay: 60, pulseDuration: 5.4, packet: true },
  { d: "M 760 -40 V 80 H 860 L 930 150 H 1060 V 240", tone: "green", delay: 160, pulseDuration: 7.8 },
  { d: "M 1180 -40 V 120 H 1080 L 1010 190 H 900", tone: "blue", delay: 120, pulseDuration: 6.9, packet: true },
  { d: "M 1480 140 H 1240 L 1160 220 H 1000 L 930 290 H 850", tone: "green", delay: 30, pulseDuration: 6.2 },
  { d: "M 1480 380 H 1320 V 300 H 1160 L 1090 230 H 980", tone: "blue", delay: 110, pulseDuration: 5.6, packet: true },
  { d: "M 1480 620 H 1220 L 1140 540 H 980 L 900 460 H 820", tone: "green", delay: 180, pulseDuration: 7.4 },
  { d: "M 1480 840 H 1180 V 750 H 990 L 920 680 H 820", tone: "blue", delay: 230, pulseDuration: 6.4, packet: true },
  { d: "M 320 940 V 790 H 440 L 520 710 H 630 L 700 640", tone: "green", delay: 80, pulseDuration: 6.8 },
  { d: "M 760 940 V 840 H 860 L 930 770 H 1040 V 690", tone: "blue", delay: 170, pulseDuration: 7.6, packet: true },
  { d: "M 1160 940 V 810 H 1060 L 990 740 H 900", tone: "green", delay: 200, pulseDuration: 5.9 },
];

const CIRCUIT_NODES: Array<{ x: number; y: number; tone: Tone; delay: number }> = [
  { x: 470, y: 260, tone: "green", delay: 560 },
  { x: 500, y: 260, tone: "blue", delay: 600 },
  { x: 640, y: 520, tone: "green", delay: 700 },
  { x: 700, y: 690, tone: "blue", delay: 760 },
  { x: 610, y: 180, tone: "blue", delay: 520 },
  { x: 680, y: 250, tone: "green", delay: 640 },
  { x: 900, y: 290, tone: "blue", delay: 620 },
  { x: 850, y: 290, tone: "green", delay: 660 },
  { x: 980, y: 230, tone: "blue", delay: 580 },
  { x: 820, y: 460, tone: "green", delay: 720 },
  { x: 820, y: 680, tone: "blue", delay: 780 },
  { x: 700, y: 640, tone: "green", delay: 700 },
  { x: 900, y: 740, tone: "green", delay: 740 },
  { x: 1040, y: 690, tone: "blue", delay: 800 },
  { x: 620, y: 330, tone: "green", delay: 600 },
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
        <span className="ctf-boot-aurora ctf-boot-aurora-a" />
        <span className="ctf-boot-aurora ctf-boot-aurora-b" />
        <svg
          className="ctf-boot-circuits"
          viewBox="0 0 1440 900"
          preserveAspectRatio="xMidYMid slice"
          focusable="false"
        >
          <defs>
            <linearGradient id="ctf-boot-stroke-green" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#06AC6A" stopOpacity="0.2" />
              <stop offset="0.5" stopColor="#06AC6A" stopOpacity="0.78" />
              <stop offset="1" stopColor="#13A9E3" stopOpacity="0.3" />
            </linearGradient>
            <linearGradient id="ctf-boot-stroke-blue" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#13A9E3" stopOpacity="0.2" />
              <stop offset="0.5" stopColor="#13A9E3" stopOpacity="0.72" />
              <stop offset="1" stopColor="#06AC6A" stopOpacity="0.28" />
            </linearGradient>
          </defs>

          <g fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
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
            <g fill="none" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              {CIRCUIT_PATHS.map((item) => (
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
                  r="7"
                  fill={node.tone === "green" ? "#06AC6A" : "#13A9E3"}
                  style={cssVars({ "--boot-node-delay": `${node.delay}ms` })}
                />
                <circle
                  className={`ctf-boot-node-core is-${node.tone}`}
                  r="2.4"
                  fill="#FFFFFF"
                  style={cssVars({ "--boot-node-delay": `${node.delay}ms` })}
                />
              </g>
            ))}
          </g>

          {!reduced && (
            <g>
              {CIRCUIT_PATHS.filter((item) => item.packet).map((item, index) => (
                <circle
                  key={`packet-${item.d}`}
                  className={`ctf-boot-packet is-${item.tone}`}
                  r="3.1"
                  fill={item.tone === "green" ? "#06AC6A" : "#13A9E3"}
                >
                  <animateMotion
                    dur={`${item.pulseDuration + 0.9}s`}
                    begin={`${1400 + index * 260}ms`}
                    repeatCount="indefinite"
                    path={item.d}
                  />
                </circle>
              ))}
            </g>
          )}
        </svg>
      </div>

      <div className="ctf-boot-stage">
        <div className="ctf-boot-mark">
          <span className="ctf-boot-fluid" aria-hidden="true" />
          <span className="ctf-boot-halo" aria-hidden="true" />
          <div className="ctf-boot-orbit" aria-hidden="true">
            <svg className="ctf-boot-orbit-svg" viewBox="0 0 400 400" focusable="false">
              <defs>
                <linearGradient id="ctf-boot-orbit-green" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#06AC6A" stopOpacity="0.9" />
                  <stop offset="1" stopColor="#13A9E3" stopOpacity="0.35" />
                </linearGradient>
                <linearGradient id="ctf-boot-orbit-blue" x1="1" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#13A9E3" stopOpacity="0.85" />
                  <stop offset="1" stopColor="#06AC6A" stopOpacity="0.3" />
                </linearGradient>
              </defs>

              <circle
                className="ctf-boot-orbit-guide"
                cx="200"
                cy="200"
                r="172"
                pathLength={1}
                stroke="#13A9E3"
                strokeOpacity="0.16"
              />
              <path
                className="ctf-boot-hex"
                d="M 200 50 L 330 125 L 330 275 L 200 350 L 70 275 L 70 125 Z"
                pathLength={1}
                stroke="url(#ctf-boot-orbit-green)"
                strokeOpacity="0.42"
              />
              <g className="ctf-boot-orbit-rotate ctf-boot-orbit-rotate-a">
                <circle
                  className="ctf-boot-arc"
                  cx="200"
                  cy="200"
                  r="172"
                  pathLength={1}
                  stroke="url(#ctf-boot-orbit-green)"
                />
              </g>
              <g className="ctf-boot-orbit-rotate ctf-boot-orbit-rotate-b">
                <circle
                  className="ctf-boot-arc ctf-boot-arc-blue"
                  cx="200"
                  cy="200"
                  r="146"
                  pathLength={1}
                  stroke="url(#ctf-boot-orbit-blue)"
                />
              </g>
              <g className="ctf-boot-orbit-rotate ctf-boot-orbit-rotate-c">
                <circle className="ctf-boot-orbit-spark" cx="200" cy="28" r="3.4" fill="#13A9E3" />
                <circle className="ctf-boot-orbit-spark" cx="200" cy="372" r="2.6" fill="#06AC6A" />
              </g>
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
          <span className="ctf-boot-sheen" aria-hidden="true" />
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
