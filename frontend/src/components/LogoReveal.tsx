import { useEffect, useRef } from "react";
import { LiquidGlassLogo } from "./liquid-glass-logo/liquid-glass-logo";
import { liquidGlassLogoDefaults, liquidGlassLogoFinishTime } from "./liquid-glass-logo/liquid-glass-logo-renderer";

const QUICK_REVEAL_MS = 280;
const REDUCED_REVEAL_MS = 700;

export default function LogoReveal({
  quick = false,
  onDone,
}: {
  quick?: boolean;
  onDone?: () => void;
}) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  const tuning = {
    ...liquidGlassLogoDefaults,
    theme: "dark" as const,
    background: "#000000",
    logo: "/brand/kiut-digital-club-logo.png",
    mark: "",
    text: "",
    ending: "logo" as const,
    tile: false,
    logoColor: "original",
    logoSize: 320,
    logoScale: 0.82,
    finalLogoScale: 1,
    speed: quick ? 1.6 : 1,
  };

  useEffect(() => {
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let duration = quick ? QUICK_REVEAL_MS : reduced ? REDUCED_REVEAL_MS : liquidGlassLogoFinishTime(tuning) * 1000 / tuning.speed;
    // Keep a sensible minimum so the animation is visible.
    duration = Math.max(duration, quick ? 200 : reduced ? 400 : 900);

    const timer = window.setTimeout(() => doneRef.current?.(), duration);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick]);

  return (
    <div
      className="ctf-reveal"
      role="status"
      aria-live="polite"
      aria-label="KIUT Digital Club"
      data-reveal={quick ? "quick" : "full"}
      style={{ position: "fixed", inset: 0, background: "#000000", zIndex: 9999 }}
    >
      <LiquidGlassLogo
        height="100%"
        logo={tuning.logo}
        mark={tuning.mark}
        text={tuning.text}
        ending={tuning.ending}
        theme={tuning.theme}
        background={tuning.background}
        tile={tuning.tile}
        logoColor={tuning.logoColor}
        logoSize={tuning.logoSize}
        logoScale={tuning.logoScale}
        finalLogoScale={tuning.finalLogoScale}
        speed={tuning.speed}
        style={{ width: "100%", height: "100%" }}
        aria-label="KIUT Digital Club"
      />
    </div>
  );
}