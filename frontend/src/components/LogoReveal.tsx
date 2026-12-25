import { useEffect, useRef } from "react";

const FULL_REVEAL_MS = 1500;
const REDUCED_REVEAL_MS = 700;
const QUICK_REVEAL_MS = 280;

const LAYERS = [
  { key: "giraffe", src: "/brand/kiut-logo-giraffe.png" },
  { key: "kiut", src: "/brand/kiut-logo-kiut.png" },
  { key: "club", src: "/brand/kiut-logo-club.png" },
] as const;

export default function LogoReveal({
  quick = false,
  onDone,
}: {
  quick?: boolean;
  onDone?: () => void;
}) {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = quick ? QUICK_REVEAL_MS : reduced ? REDUCED_REVEAL_MS : FULL_REVEAL_MS;
    const timer = window.setTimeout(() => doneRef.current?.(), duration);
    return () => window.clearTimeout(timer);
  }, [quick]);

  return (
    <div
      className={`ctf-reveal${quick ? " is-quick" : ""}`}
      role="status"
      aria-live="polite"
      aria-label="KIUT Digital Club"
      data-reveal={quick ? "quick" : "full"}
    >
      <div className="ctf-reveal-stage" aria-hidden="true">
        <div className="ctf-reveal-logo">
          {LAYERS.map((layer) => (
            <img
              key={layer.key}
              className={`ctf-reveal-layer ctf-reveal-${layer.key}`}
              src={layer.src}
              alt=""
              width={960}
              height={654}
              draggable={false}
            />
          ))}
        </div>
        <span className="ctf-reveal-rule" />
      </div>
    </div>
  );
}
