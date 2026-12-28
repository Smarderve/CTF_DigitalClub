import { useEffect, useRef, useState } from "react";
import { createLiquidRevealRenderer, type LiquidRevealRenderer } from "./liquid-reveal-webgl";
import { DIGITAL_CLUB_LOGO_HEIGHT, DIGITAL_CLUB_LOGO_TRANSPARENT, DIGITAL_CLUB_LOGO_WIDTH } from "../brand";
import { prefersReducedMotion } from "./transitionTiming";

export const REVEAL_TIMELINE = {
  pourEnd: 1200,
  coverEnd: 2500,
  logoStart: 2000,
  logoEnd: 3400,
  dashboardStart: 3200,
  total: 4800,
} as const;

// Logout uses the same liquid and logo scene in a shorter window so the whole
// exit (slide up + liquid + logo + login reveal) stays within about five seconds.
export const LOGOUT_REVEAL_MS = 3300;
export const REDUCED_REVEAL_MS = 800;

export type LogoRevealVariant = "entry" | "logout";

const LOGO_SRC = DIGITAL_CLUB_LOGO_TRANSPARENT;

type RevealMode = "pending" | "webgl" | "fallback" | "reduced";

export default function LogoReveal({
  onDone,
  variant = "entry",
}: {
  onDone?: () => void;
  variant?: LogoRevealVariant;
}) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reduced] = useState(prefersReducedMotion);
  const [mode, setMode] = useState<RevealMode>(() => (reduced ? "reduced" : "pending"));

  useEffect(() => {
    let disposed = false;

    if (reduced) {
      const timer = window.setTimeout(() => {
        if (!disposed) doneRef.current?.();
      }, REDUCED_REVEAL_MS);
      return () => {
        disposed = true;
        window.clearTimeout(timer);
      };
    }

    const totalMs = variant === "logout" ? LOGOUT_REVEAL_MS : REVEAL_TIMELINE.total;
    const timeScale = REVEAL_TIMELINE.total / totalMs;
    let renderer: LiquidRevealRenderer | null = null;
    const canvas = canvasRef.current;
    if (canvas) {
      try {
        renderer = createLiquidRevealRenderer(canvas, {
          logoSrc: LOGO_SRC,
          durationMs: totalMs,
          timeScale,
          onFailure: () => {
            if (!disposed) setMode("fallback");
          },
        });
      } catch {
        renderer = null;
      }
    }
    setMode(renderer ? "webgl" : "fallback");

    const timer = window.setTimeout(() => {
      if (!disposed) doneRef.current?.();
    }, totalMs);

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      renderer?.dispose();
    };
  }, [reduced, variant]);

  const isReduced = reduced || mode === "reduced";

  return (
    <div
      className={`ctf-reveal${isReduced ? " is-reduced" : ""}${variant === "logout" ? " is-logout" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="KIUT Digital Club"
      data-reveal={isReduced ? "reduced" : "full"}
      data-mode={mode}
      data-variant={variant}
    >
      <canvas ref={canvasRef} className="ctf-reveal-liquid" aria-hidden="true" />
      <div className="ctf-reveal-fallback" aria-hidden="true">
        <span className="ctf-reveal-blob ctf-reveal-blob-a" />
        <span className="ctf-reveal-blob ctf-reveal-blob-b" />
        <span className="ctf-reveal-blob ctf-reveal-blob-c" />
        <span className="ctf-reveal-sheen" />
      </div>
      <div className="ctf-reveal-logo-wrap" aria-hidden="true">
        <img
          className="ctf-reveal-logo-img"
          src={LOGO_SRC}
          alt=""
          width={DIGITAL_CLUB_LOGO_WIDTH}
          height={DIGITAL_CLUB_LOGO_HEIGHT}
          draggable={false}
        />
      </div>
    </div>
  );
}
