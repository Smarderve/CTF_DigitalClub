import { useId, type ReactNode } from "react";

type ArtProps = {
  size?: number;
  className?: string;
};

type RankPalette = {
  primary: string;
  secondary: string;
  highlight: string;
  shadow: string;
  glow: string;
};

/* Original KIUT Digital Club rank palette. Each tier has its own metallic grade. */
const RANK_PALETTE: Record<string, RankPalette> = {
  initiate: { primary: "#d7e8df", secondary: "#839f92", highlight: "#ffffff", shadow: "#10201a", glow: "rgba(199, 226, 213, 0.4)" },
  analyst: { primary: "#5fe3a8", secondary: "#06ac6a", highlight: "#eafff5", shadow: "#062a1d", glow: "rgba(6, 172, 106, 0.44)" },
  operator: { primary: "#5bc9f5", secondary: "#13a9e3", highlight: "#e8f9ff", shadow: "#062433", glow: "rgba(19, 169, 227, 0.44)" },
  specialist: { primary: "#63e0ea", secondary: "#5a7df0", highlight: "#edffff", shadow: "#0d1b3d", glow: "rgba(90, 125, 240, 0.42)" },
  expert: { primary: "#f7cf6a", secondary: "#d38d28", highlight: "#fff9dd", shadow: "#332006", glow: "rgba(247, 207, 106, 0.42)" },
  elite: { primary: "#4ee4d0", secondary: "#0fa9a6", highlight: "#eafffb", shadow: "#052c2a", glow: "rgba(78, 228, 208, 0.42)" },
  master: { primary: "#ff7f9e", secondary: "#c72d5d", highlight: "#fff0f4", shadow: "#350a18", glow: "rgba(255, 127, 158, 0.42)" },
  grandmaster: { primary: "#ffe6a0", secondary: "#13a9e3", highlight: "#ffffff", shadow: "#2a1c04", glow: "rgba(255, 230, 160, 0.5)" },
};

function EmblemDefs({ id, palette }: { id: string; palette: RankPalette }) {
  return (
    <defs>
      <linearGradient id={`${id}-metal`} x1="16" y1="8" x2="104" y2="114" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={palette.highlight} />
        <stop offset="0.24" stopColor={palette.primary} />
        <stop offset="0.58" stopColor={palette.secondary} />
        <stop offset="0.84" stopColor={palette.shadow} />
        <stop offset="1" stopColor="#06120e" />
      </linearGradient>
      <linearGradient id={`${id}-metal-soft`} x1="20" y1="18" x2="96" y2="102" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={palette.primary} />
        <stop offset="0.52" stopColor={palette.secondary} stopOpacity="0.82" />
        <stop offset="1" stopColor={palette.shadow} />
      </linearGradient>
      <linearGradient id={`${id}-rim`} x1="14" y1="10" x2="102" y2="110" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#f4fffa" />
        <stop offset="0.35" stopColor={palette.primary} />
        <stop offset="0.7" stopColor={palette.shadow} />
        <stop offset="1" stopColor="#020a07" />
      </linearGradient>
      <linearGradient id={`${id}-core`} x1="38" y1="30" x2="84" y2="92" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={palette.highlight} />
        <stop offset="0.46" stopColor={palette.primary} />
        <stop offset="1" stopColor={palette.secondary} />
      </linearGradient>
      <linearGradient id={`${id}-edge`} x1="18" y1="16" x2="104" y2="108" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.96" />
        <stop offset="0.42" stopColor={palette.primary} stopOpacity="0.7" />
        <stop offset="1" stopColor="#ffffff" stopOpacity="0.08" />
      </linearGradient>
      <linearGradient id={`${id}-sheen`} x1="22" y1="12" x2="92" y2="96" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.52" />
        <stop offset="0.32" stopColor="#ffffff" stopOpacity="0.08" />
        <stop offset="0.64" stopColor="#ffffff" stopOpacity="0" />
      </linearGradient>
      <radialGradient id={`${id}-halo`} cx="0.5" cy="0.45" r="0.55">
        <stop offset="0" stopColor={palette.primary} stopOpacity="0.3" />
        <stop offset="0.5" stopColor={palette.secondary} stopOpacity="0.13" />
        <stop offset="1" stopColor={palette.secondary} stopOpacity="0" />
      </radialGradient>
      <filter id={`${id}-glow`} x="-35%" y="-35%" width="170%" height="170%">
        <feGaussianBlur stdDeviation="2.4" result="blur" />
        <feMerge>
          <feMergeNode in="blur" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </defs>
  );
}

function EmblemShape({ rank, id }: { rank: string; id: string }) {
  const metal = `url(#${id}-metal)`;
  const soft = `url(#${id}-metal-soft)`;
  const rim = `url(#${id}-rim)`;
  const core = `url(#${id}-core)`;
  const edge = `url(#${id}-edge)`;
  const sheen = `url(#${id}-sheen)`;
  const glow = `url(#${id}-glow)`;
  const c = {
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  };
  const darkWell = "#06130f";

  const shapes: Record<string, ReactNode> = {
    initiate: (
      <g {...c}>
        {/* Humble compass-diamond with twin ossicone prongs. */}
        <path d="M60 22 L91 44 L85 84 L60 106 L35 84 L29 44 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M60 28 L85 46 L80 81 L60 99 L40 81 L35 46 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M45 37 L49 15 L56 34 M75 37 L71 15 L64 34" fill="none" stroke={soft} strokeWidth="5.2" />
        <path d="M46 35 L50 19 L54 34 M74 35 L70 19 L66 34" fill="none" stroke={sheen} strokeWidth="1.1" />
        <path d="M60 41 L75 56 L60 88 L45 56 Z" fill={darkWell} fillOpacity="0.82" stroke={edge} strokeWidth="1.2" />
        <path d="M60 49 L68 57 L60 76 L52 57 Z" fill={core} filter={glow} />
        <path d="M60 55 L63.5 58.5 L60 65 L56.5 58.5 Z" fill="#06130f" />
        <path d="M35 46 L45 56 M85 46 L75 56 M40 81 L49 71 M80 81 L71 71" stroke={edge} strokeOpacity="0.24" strokeWidth="0.9" />
      </g>
    ),
    analyst: (
      <g {...c}>
        {/* Six-sided scanner crest with a focused lens. */}
        <path d="M60 17 L96 37 L96 82 L60 103 L24 82 L24 37 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M60 23 L90 40 L90 79 L60 97 L30 79 L30 40 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M40 35 L45 16 L53 34 M80 35 L75 16 L67 34" fill="none" stroke={soft} strokeWidth="5" />
        <path d="M41 33 L46 20 L51 34 M79 33 L74 20 L69 34" fill="none" stroke={sheen} strokeWidth="1.1" />
        <path d="M60 34 L82 46 L82 74 L60 86 L38 74 L38 46 Z" fill={darkWell} fillOpacity="0.84" stroke={edge} strokeWidth="1.2" />
        <path d="M41 60 Q60 41 79 60 Q60 79 41 60 Z" fill="none" stroke={core} strokeWidth="2.5" filter={glow} />
        <circle cx="60" cy="60" r="7" fill={core} filter={glow} />
        <circle cx="60" cy="60" r="2.7" fill={darkWell} />
        <path d="M60 23 L60 34 M30 40 L38 46 M90 40 L82 46 M30 79 L38 74 M90 79 L82 74 M60 97 L60 86" stroke={edge} strokeOpacity="0.58" strokeWidth="1.1" />
        <circle cx="60" cy="23" r="1.7" fill="#ffffff" />
        <circle cx="90" cy="40" r="1.7" fill="#ffffff" fillOpacity="0.85" />
        <circle cx="30" cy="40" r="1.7" fill="#ffffff" fillOpacity="0.85" />
      </g>
    ),
    operator: (
      <g {...c}>
        {/* Forward arrow shield with split wing blades. */}
        <path d="M60 15 L102 34 L92 76 L60 105 L28 76 L18 34 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M27 43 L7 53 L26 64 M93 43 L113 53 L94 64" fill={soft} stroke={edge} strokeWidth="1.1" />
        <path d="M60 22 L94 37 L86 72 L60 97 L34 72 L26 37 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M60 33 L80 44 L73 68 L60 85 L47 68 L40 44 Z" fill={darkWell} fillOpacity="0.84" stroke={edge} strokeWidth="1.2" />
        <path d="M46 55 L60 47 L74 55 M47 65 L60 57 L73 65" fill="none" stroke={core} strokeWidth="3" filter={glow} />
        <path d="M60 69 L66 75 L60 81 L54 75 Z" fill={core} filter={glow} />
        <path d="M60 22 L60 33 M26 37 L40 44 M94 37 L80 44 M34 72 L47 68 M86 72 L73 68" stroke={edge} strokeOpacity="0.5" strokeWidth="1.1" />
        <path d="M33 44 L44 49" stroke={sheen} strokeWidth="2" strokeOpacity="0.5" />
      </g>
    ),
    specialist: (
      <g {...c}>
        {/* Octagonal relay crest with branched signal traces. */}
        <path d="M58 13 L64 31 M78 18 L73 34" fill="none" stroke={soft} strokeWidth="4.6" />
        <path d="M60 17 L92 33 L100 62 L84 91 L60 104 L36 91 L20 62 L28 33 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M60 24 L86 37 L92 61 L79 84 L60 95 L41 84 L28 61 L34 37 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M60 33 L80 44 L85 62 L73 80 L60 88 L47 80 L35 62 L40 44 Z" fill={darkWell} fillOpacity="0.86" stroke={edge} strokeWidth="1.2" />
        <path d="M60 39 L60 62 L76 70 M60 62 L44 70 M60 62 L60 84 M76 70 L80 47 M44 70 L40 47" fill="none" stroke={core} strokeWidth="2.1" filter={glow} />
        <circle cx="60" cy="62" r="6" fill={core} filter={glow} />
        <circle cx="60" cy="62" r="2.3" fill={darkWell} />
        <circle cx="60" cy="39" r="2.7" fill={core} />
        <circle cx="76" cy="70" r="2.7" fill={core} />
        <circle cx="44" cy="70" r="2.7" fill={core} />
        <circle cx="80" cy="47" r="2" fill={core} />
        <circle cx="40" cy="47" r="2" fill={core} />
        <path d="M20 62 L35 62 M100 62 L85 62 M28 33 L40 44 M92 33 L80 44" stroke={edge} strokeOpacity="0.48" strokeWidth="1.1" />
      </g>
    ),
    expert: (
      <g {...c}>
        {/* Tall faceted spear crest with sweeping side blades. */}
        <path d="M47 38 L50 11 L57 33 M73 38 L70 11 L63 33 M60 28 L66 8 L71 30" fill="none" stroke={soft} strokeWidth="5" />
        <path d="M26 50 L5 21 L35 42 M94 50 L115 21 L85 42" fill={soft} stroke={edge} strokeWidth="1.1" />
        <path d="M60 14 L89 30 L95 58 L81 89 L60 107 L39 89 L25 58 L31 30 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M60 21 L83 34 L88 57 L77 82 L60 98 L43 82 L32 57 L37 34 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M60 32 L81 45 L76 69 L60 90 L44 69 L39 45 Z" fill={darkWell} fillOpacity="0.86" stroke={edge} strokeWidth="1.2" />
        <path d="M60 42 L69 58 L60 81 L51 58 Z" fill={core} filter={glow} />
        <path d="M60 50 L63.5 58 L60 69 L56.5 58 Z" fill={darkWell} />
        <path d="M60 42 L60 14 M51 58 L39 45 M69 58 L81 45 M60 81 L60 107" stroke={edge} strokeOpacity="0.42" strokeWidth="1" />
        <path d="M40 37 L54 27" stroke={sheen} strokeWidth="2.2" strokeOpacity="0.55" />
      </g>
    ),
    elite: (
      <g {...c}>
        {/* Double-winged crest carrying three ascending rank bars. */}
        <path d="M45 37 L50 13 L57 34 M75 37 L70 13 L63 34 M60 28 L65 9 L70 29" fill="none" stroke={soft} strokeWidth="4.6" />
        <path d="M60 18 L93 34 L86 72 L60 104 L34 72 L27 34 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M86 42 L115 19 L97 51 L113 60 L88 65 M34 42 L5 19 L23 51 L7 60 L32 65" fill={soft} stroke={edge} strokeWidth="1.1" />
        <path d="M60 25 L86 37 L80 69 L60 95 L40 69 L34 37 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M60 34 L79 45 L74 67 L60 86 L46 67 L41 45 Z" fill={darkWell} fillOpacity="0.86" stroke={edge} strokeWidth="1.2" />
        <path d="M47 68 L47 58 L53 58 L53 66 L58 66 L58 51 L63 51 L63 66 L68 66 L68 58 L74 58 L74 68 Z" fill={core} filter={glow} />
        <path d="M60 25 L60 34 M34 37 L41 45 M86 37 L79 45 M40 69 L46 67 M80 69 L74 67" stroke={edge} strokeOpacity="0.5" strokeWidth="1.1" />
      </g>
    ),
    master: (
      <g {...c}>
        {/* Crowned master crest with orbital rings around a faceted gem. */}
        <path d="M37 41 L37 14 L48 30 L60 9 L72 30 L83 14 L83 41" fill={rim} stroke={edge} strokeWidth="1.2" />
        <path d="M60 18 L97 35 L92 75 L60 105 L28 75 L23 35 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M60 25 L90 39 L86 71 L60 97 L34 71 L30 39 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M60 30 L81 42 L78 68 L60 88 L42 68 L39 42 Z" fill={darkWell} fillOpacity="0.86" stroke={edge} strokeWidth="1.2" />
        <ellipse cx="60" cy="59" rx="37" ry="13" fill="none" stroke={core} strokeWidth="1.8" strokeOpacity="0.9" transform="rotate(-18 60 59)" filter={glow} />
        <ellipse cx="60" cy="59" rx="13" ry="37" fill="none" stroke={core} strokeWidth="1.4" strokeOpacity="0.55" transform="rotate(18 60 59)" />
        <path d="M60 41 L72 59 L60 78 L48 59 Z" fill={core} filter={glow} />
        <path d="M60 49 L65 59 L60 69 L55 59 Z" fill={darkWell} />
        <circle cx="23" cy="35" r="2" fill="#ffffff" />
        <circle cx="97" cy="35" r="2" fill="#ffffff" />
        <circle cx="60" cy="18" r="2.2" fill="#ffffff" />
      </g>
    ),
    grandmaster: (
      <g {...c}>
        {/* Radiant octagonal halo, layered wings and five-spire crown. */}
        <path d="M38 41 L33 12 L48 28 L60 5 L72 28 L87 12 L82 41" fill={rim} stroke={edge} strokeWidth="1.2" />
        <path d="M60 7 L98 25 L108 60 L89 94 L60 113 L31 94 L12 60 L22 25 Z" fill="none" stroke={soft} strokeWidth="2.2" strokeOpacity="0.62" />
        <path d="M60 17 L93 34 L89 75 L60 102 L31 75 L27 34 Z" fill={rim} stroke="#020a07" strokeWidth="2.4" strokeOpacity="0.8" />
        <path d="M25 45 L4 32 L20 61 L4 89 L28 73 M95 45 L116 32 L100 61 L116 89 L92 73" fill={soft} stroke={edge} strokeWidth="1.1" />
        <path d="M60 23 L87 37 L84 71 L60 94 L36 71 L33 37 Z" fill={metal} stroke={edge} strokeWidth="1.5" />
        <path d="M60 31 L81 43 L78 67 L60 85 L42 67 L39 43 Z" fill={darkWell} fillOpacity="0.86" stroke={edge} strokeWidth="1.2" />
        <path d="M60 38 L73 60 L60 82 L47 60 Z" fill={core} filter={glow} />
        <path d="M60 48 L65 60 L60 72 L55 60 Z" fill={darkWell} />
        <path d="M60 23 L65 32 L60 38 L55 32 Z M60 82 L65 89 L60 100 L55 89 Z M34 60 L43 55 L43 65 Z M86 60 L77 55 L77 65 Z" fill="#ffffff" />
        <circle cx="60" cy="60" r="3.4" fill={rim} />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <circle
            key={angle}
            cx={60 + 47 * Math.cos((angle * Math.PI) / 180)}
            cy={60 + 47 * Math.sin((angle * Math.PI) / 180)}
            r="1.8"
            fill="#ffffff"
            fillOpacity="0.9"
          />
        ))}
        <path d="M35 39 L52 27" stroke={sheen} strokeWidth="2.4" strokeOpacity="0.62" />
      </g>
    ),
  };
  return <>{shapes[rank] ?? shapes.initiate}</>;
}

export function RankEmblem({ rank = "initiate", size = 112, className = "" }: ArtProps & { rank?: string }) {
  const rawId = useId();
  const id = `rk-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const palette = RANK_PALETTE[rank] ?? RANK_PALETTE.initiate;
  return (
    <span
      className={`ctf-rank-emblem ctf-rank-emblem--${rank}${className ? ` ${className}` : ""}`}
      style={{ width: size, height: size, filter: `drop-shadow(0 10px 22px ${palette.glow})` }}
    >
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${rank} rank emblem`}>
        <EmblemDefs id={id} palette={palette} />
        <circle cx="60" cy="58" r="55" fill={`url(#${id}-halo)`} />
        <EmblemShape rank={rank} id={id} />
      </svg>
    </span>
  );
}

export type AchievementVariant = "first-blood" | "trophy" | "medal" | "star" | "shield" | "crown" | "flag" | "target";

const ACHIEVEMENT_TONES: Record<AchievementVariant, { primary: string; secondary: string }> = {
  "first-blood": { primary: "#ff8a6b", secondary: "#c9243f" },
  trophy: { primary: "#f7cf6a", secondary: "#b8791f" },
  medal: { primary: "#5fe3a8", secondary: "#06ac6a" },
  star: { primary: "#5bc9f5", secondary: "#13a9e3" },
  shield: { primary: "#4ee4d0", secondary: "#0f8f93" },
  crown: { primary: "#ffe6a0", secondary: "#d09b2e" },
  flag: { primary: "#ff7f9e", secondary: "#b72a58" },
  target: { primary: "#63e0ea", secondary: "#5571e0" },
};

function AchievementMark({ variant, id }: { variant: AchievementVariant; id: string }) {
  const core = `url(#${id}-core)`;
  const line = { strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  if (variant === "first-blood") {
    return (
      <g>
        <path d="M16 5 C20 11 25 15 25 21 A9 9 0 1 1 7 21 C7 15 12 11 16 5 Z" fill={core} />
        <path d="M16 13 L20 21 L16 27 L12 21 Z" fill="#21060c" fillOpacity="0.62" />
        <path d="M13 19 C13.5 16.5 15 15.2 16 13.8" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.2" {...line} />
      </g>
    );
  }
  switch (variant) {
    case "trophy":
      return (
        <g {...line}>
          <path d="M10 7 H22 V13 C22 17 19.5 19.5 16 19.5 C12.5 19.5 10 17 10 13 Z" fill={core} />
          <path d="M10 9 H6 C6 14 8 16 11 16 M22 9 H26 C26 14 24 16 21 16" fill="none" stroke={core} strokeWidth="1.8" />
          <path d="M14.5 19.5 H17.5 V23 H20.5 V26 H11.5 V23 H14.5 Z" fill={core} />
        </g>
      );
    case "medal":
      return (
        <g {...line}>
          <path d="M11 4 L15 12 L19 4 M21 4 L18 13" fill="none" stroke={core} strokeWidth="2" />
          <circle cx="16" cy="20" r="7" fill={core} />
          <path d="M16 16 L17.6 19 L21 19.4 L18.4 21.7 L19.2 25 L16 23.2 L12.8 25 L13.6 21.7 L11 19.4 L14.4 19 Z" fill="#06130f" fillOpacity="0.75" />
        </g>
      );
    case "star":
      return <path d="M16 5 L19.2 12.2 L27 13 L21.2 18 L22.8 26 L16 22 L9.2 26 L10.8 18 L5 13 L12.8 12.2 Z" fill={core} />;
    case "shield":
      return (
        <g {...line}>
          <path d="M16 5 L26 9 V17 C26 22 21.6 25.6 16 28 C10.4 25.6 6 22 6 17 V9 Z" fill={core} />
          <path d="M10.5 16.5 L14.5 20.5 L22 12" fill="none" stroke="#06130f" strokeWidth="2.2" />
        </g>
      );
    case "crown":
      return (
        <g>
          <path d="M6 21 L4 10 L11 15 L16 6 L21 15 L28 10 L26 21 Z" fill={core} />
          <path d="M7 24 H25 V27 H7 Z" fill={core} />
          <circle cx="16" cy="4" r="1.6" fill="#ffffff" />
        </g>
      );
    case "flag":
      return (
        <g {...line}>
          <path d="M9 5 V28" stroke={core} strokeWidth="2.2" />
          <path d="M9 7 H25 L21 12.5 L25 18 H9 Z" fill={core} />
        </g>
      );
    case "target":
      return (
        <g {...line}>
          <circle cx="16" cy="16" r="10" fill="none" stroke={core} strokeWidth="2" />
          <circle cx="16" cy="16" r="5.5" fill="none" stroke={core} strokeWidth="1.7" />
          <path d="M16 3 V9 M16 23 V29 M3 16 H9 M23 16 H29" stroke={core} strokeWidth="1.8" />
          <circle cx="16" cy="16" r="2" fill={core} />
        </g>
      );
  }
}

export function AchievementBadge({
  variant = "star",
  size = 30,
  className = "",
}: ArtProps & { variant?: AchievementVariant }) {
  const rawId = useId();
  const id = `ach-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const tone = ACHIEVEMENT_TONES[variant];
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} role="img" aria-label={`${variant.replace("-", " ")} achievement badge`}>
      <defs>
        <linearGradient id={`${id}-plate`} x1="4" y1="2" x2="28" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#eafff5" />
          <stop offset="0.3" stopColor={tone.primary} />
          <stop offset="0.7" stopColor={tone.secondary} />
          <stop offset="1" stopColor="#07130f" />
        </linearGradient>
        <linearGradient id={`${id}-core`} x1="8" y1="6" x2="24" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.35" stopColor={tone.primary} />
          <stop offset="1" stopColor={tone.secondary} />
        </linearGradient>
      </defs>
      <path d="M16 1.5 L28.5 8.5 L28.5 23.5 L16 30.5 L3.5 23.5 L3.5 8.5 Z" fill={`url(#${id}-plate)`} stroke={`url(#${id}-core)`} strokeWidth="1.2" strokeLinejoin="round" />
      <path d="M16 4.3 L25.8 10 L25.8 22 L16 27.7 L6.2 22 L6.2 10 Z" fill="#06130f" fillOpacity="0.72" />
      <AchievementMark variant={variant} id={id} />
    </svg>
  );
}

export function FirstBloodSigil({ size = 24, className = "" }: ArtProps) {
  const rawId = useId();
  const id = `fb-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg viewBox="0 0 36 36" width={size} height={size} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-rim`} x1="4" y1="3" x2="32" y2="34" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#f4fffa" />
          <stop offset="0.35" stopColor="#bfe3d2" />
          <stop offset="0.7" stopColor="#406b5b" />
          <stop offset="1" stopColor="#07130f" />
        </linearGradient>
        <linearGradient id={`${id}-gem`} x1="12" y1="7" x2="25" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff1e8" />
          <stop offset="0.38" stopColor="#ff8a6b" />
          <stop offset="1" stopColor="#c9243f" />
        </linearGradient>
        <radialGradient id={`${id}-halo`} cx="0.5" cy="0.45" r="0.55">
          <stop offset="0" stopColor="#ff7a5c" stopOpacity="0.32" />
          <stop offset="1" stopColor="#ff7a5c" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="18" cy="18" r="17" fill={`url(#${id}-halo)`} />
      <path d="M18 1.8 L30.2 6.8 L34 19 L27.8 30 L18 34.2 L8.2 30 L2 19 L5.8 6.8 Z" fill={`url(#${id}-rim)`} stroke="#eafff5" strokeOpacity="0.35" strokeWidth="0.8" />
      <path d="M18 5.2 L27.2 9 L30 19 L25.2 27.2 L18 30.6 L10.8 27.2 L6 19 L8.8 9 Z" fill="#07130f" fillOpacity="0.82" stroke="#d8f5e7" strokeOpacity="0.28" strokeWidth="0.7" />
      <path d="M18 6.5 C22 12.4 26 16.4 26 21.6 A8 8 0 1 1 10 21.6 C10 16.4 14 12.4 18 6.5 Z" fill={`url(#${id}-gem)`} stroke="#fff1e8" strokeOpacity="0.55" strokeWidth="0.8" />
      <path d="M18 13.2 L21.6 21.2 L18 27.4 L14.4 21.2 Z" fill="#380711" fillOpacity="0.72" />
      <path d="M18 16.5 L19.7 21 L18 24.1 L16.3 21 Z" fill="#fff1e8" />
      <path d="M14.2 18.6 C14.6 16.4 15.8 14.9 17 13.4" fill="none" stroke="#ffffff" strokeOpacity="0.75" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function SolvedSigil({ size = 24, className = "", completed = true }: ArtProps & { completed?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden="true">
      <path d="M16 2 L28 8 L28 22 L16 30 L4 22 L4 8 Z" fill={completed ? "#06ac6a" : "none"} fillOpacity="0.22" stroke={completed ? "#39d6ad" : "currentColor"} strokeOpacity={completed ? 0.9 : 0.35} strokeWidth="1.5" />
      <path d="M10 16.5 L14.2 20.5 L22.5 11.5" fill="none" stroke={completed ? "#7ff0c8" : "currentColor"} strokeOpacity={completed ? 1 : 0.35} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const DIFFICULTY_LEVEL: Record<string, number> = { EASY: 1, MEDIUM: 2, HARD: 3, INSANE: 4, EXPERT: 5 };

export function DifficultyGlyph({ difficulty = "EASY", size = 22, className = "" }: ArtProps & { difficulty?: string }) {
  const level = DIFFICULTY_LEVEL[difficulty] ?? 1;
  return (
    <svg viewBox="0 0 44 18" width={size * 2} height={size * 0.82} className={`ctf-diff-glyph ctf-diff-glyph--${difficulty.toLowerCase()}${className ? ` ${className}` : ""}`} aria-hidden="true">
      {[0, 1, 2, 3, 4].map((index) => (
        <path
          key={index}
          d={`M${4 + index * 8} 4 L${8 + index * 8} 9 L${4 + index * 8} 14 L${index * 8} 9 Z`}
          fill={index < level ? "currentColor" : "none"}
          fillOpacity={index < level ? 0.95 : 0}
          stroke="currentColor"
          strokeOpacity={index < level ? 1 : 0.3}
          strokeWidth="1.15"
        />
      ))}
    </svg>
  );
}

/* Original category glyphs, drawn on one consistent 24px grid. */
const CATEGORY_GLYPH: Record<string, ReactNode> = {
  "Web Exploitation": <path d="M4 6h16v12H4z M4 10h16 M8 10v8 M12 10v8" />,
  Cryptography: <path d="M8.5 12a3.5 3.5 0 1 0 3.3 4.6L15 13.4h2.3V11H15l-1.2 1.2A3.5 3.5 0 0 0 8.5 12Zm0 1.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" />,
  "Digital Forensics": <path d="M10.5 4a6.5 6.5 0 1 0 4 11.6L19.5 20 20 19.5l-4.4-5A6.5 6.5 0 0 0 10.5 4Zm0 2a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm-2 4.5h4M10.5 8v5" />,
  OSINT: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 2c2 2 3 4.2 3 7s-1 5-3 7c-2-2-3-4.2-3-7s1-5 3-7ZM3.5 12h17M5 7.5h14M5 16.5h14" />,
  "Reverse Engineering": <path d="M5 7h9a4 4 0 1 1-3.5 6H8 M8 4v6 M5 16l3-3-3-3" />,
  "Binary Exploitation (Pwn)": <path d="M8 8h8v8H8z M10 4v4M14 4v4M10 16v4M14 16v4M4 10h4M4 14h4M16 10h4M16 14h4 M10 11h4v3h-4z" />,
  Steganography: <path d="M4 5h12v12H4z M8 5h12v12H8 M6 14l3-4 2 3 2-2 2 3" />,
  Miscellaneous: <path d="M5 5h6v6H5z M13 5h6v6h-6z M5 13h6v6H5z M13 13h6v6h-6z M14 8h4M8 14v4" />,
  "Mobile Security": <path d="M8 3h8v18H8z M10 6h4 M11 18h2" />,
  "Hardware and IoT": <path d="M7 7h10v10H7z M10 10h4v4h-4z M4 10h3M4 14h3M17 10h3M17 14h3M10 4v3M14 4v3M10 17v3M14 17v3" />,
  "Network Security": <path d="M12 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM6 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM18 16a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM11 9l-4 6M13 9l4 6M8 18h8" />,
  "Cloud Security": <path d="M7 18h10a4 4 0 0 0 .8-7.9A6 6 0 0 0 6.2 9.2 4.5 4.5 0 0 0 7 18Z M9 13h6M12 10v6" />,
  "Malware Analysis": <path d="M12 4 3 20h18L12 4Zm0 5v5M12 16.5v1" />,
  "Incident Response / DFIR": <path d="M12 3 5 6v6c0 4 3 6.5 7 9 4-2.5 7-5 7-9V6l-7-3Z M7 12h3l1.5-3 2 6 1.5-3h2" />,
  "Blockchain Security": <path d="M5 6h6v6H5z M13 6h6v6h-6z M9 13h6v6H9z M11 9h2v4h-2z M13 11h2" />,
};

export function CategoryGlyph({ category = "Miscellaneous", size = 22, className = "" }: ArtProps & { category?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {CATEGORY_GLYPH[category] ?? <path d="M12 3 21 12 12 21 3 12 12 3Z M12 8v8M8 12h8" />}
    </svg>
  );
}

export function ActivityGlyph({ type, size = 22, className = "" }: ArtProps & { type?: string }) {
  if (type === "FIRST_BLOOD") return <FirstBloodSigil size={size} className={className} />;
  if (type === "ACHIEVEMENT") return <AchievementBadge variant="star" size={size} className={className} />;
  if (type === "RANK") return <AchievementBadge variant="crown" size={size} className={className} />;
  if (type === "LEVEL") return <AchievementBadge variant="medal" size={size} className={className} />;
  const paths: Record<string, ReactNode> = {
    SOLVE: <path d="M5 12.5 10 17.5 19.5 6.5" />,
    ATTEMPT: <path d="M4 12h4l2.5-6 3 12 2.5-6H20" />,
  };
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {paths[type ?? "SOLVE"] ?? paths.SOLVE}
    </svg>
  );
}

export function PointsGlyph({ size = 22, className = "" }: ArtProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path d="M12 2.5 21 8v8l-9 5.5L3 16V8l9-5.5Z" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 6.5 17.5 10v4L12 17.5 6.5 14v-4L12 6.5Z" fill="currentColor" fillOpacity="0.25" stroke="currentColor" strokeWidth="1.2" />
      <path d="M12 9.5 14.5 12 12 14.5 9.5 12 12 9.5Z" fill="currentColor" />
    </svg>
  );
}
