import { useId, type ReactNode } from "react";

type ArtProps = {
  size?: number;
  className?: string;
};

const RANK_PALETTE: Record<string, { primary: string; secondary: string }> = {
  initiate: { primary: "#7fd8c0", secondary: "#13a9e3" },
  analyst: { primary: "#35c8a1", secondary: "#13a9e3" },
  operator: { primary: "#06ac6a", secondary: "#27d6a0" },
  specialist: { primary: "#13a9e3", secondary: "#06ac6a" },
  expert: { primary: "#39d6ad", secondary: "#13a9e3" },
  elite: { primary: "#13a9e3", secondary: "#8de9ff" },
  master: { primary: "#06ac6a", secondary: "#13a9e3" },
  grandmaster: { primary: "#e8fff5", secondary: "#13a9e3" },
};

function EmblemDefs({ id, primary, secondary }: { id: string; primary: string; secondary: string }) {
  return (
    <defs>
      <linearGradient id={`${id}-metal`} x1="18" y1="10" x2="102" y2="112" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#f4fffa" />
        <stop offset="0.32" stopColor={primary} />
        <stop offset="0.72" stopColor="#0d5a45" />
        <stop offset="1" stopColor="#071b16" />
      </linearGradient>
      <linearGradient id={`${id}-core`} x1="36" y1="32" x2="84" y2="90" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor={secondary} />
        <stop offset="1" stopColor={primary} />
      </linearGradient>
      <linearGradient id={`${id}-edge`} x1="20" y1="20" x2="100" y2="104" gradientUnits="userSpaceOnUse">
        <stop offset="0" stopColor="#ffffff" stopOpacity="0.92" />
        <stop offset="0.5" stopColor={secondary} stopOpacity="0.55" />
        <stop offset="1" stopColor="#ffffff" stopOpacity="0.12" />
      </linearGradient>
      <radialGradient id={`${id}-halo`} cx="0.5" cy="0.46" r="0.54">
        <stop offset="0" stopColor={secondary} stopOpacity="0.34" />
        <stop offset="0.55" stopColor={primary} stopOpacity="0.12" />
        <stop offset="1" stopColor={primary} stopOpacity="0" />
      </radialGradient>
      <filter id={`${id}-glow`} x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.8" result="blur" />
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
  const core = `url(#${id}-core)`;
  const edge = `url(#${id}-edge)`;
  const glow = `url(#${id}-glow)`;
  const common = {
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  };

  const shapes: Record<string, ReactNode> = {
    initiate: (
      <g {...common}>
        <path d="M60 30 L88 54 L78 92 L60 104 L42 92 L32 54 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M45 33 L50 16 L56 33 M75 33 L70 16 L64 33" fill="none" stroke={metal} strokeWidth="5" />
        <path d="M60 48 L74 62 L60 86 L46 62 Z" fill="#071b16" fillOpacity="0.62" stroke={edge} strokeWidth="1.4" />
        <path d="M60 58 L66 64 L60 74 L54 64 Z" fill={core} filter={glow} />
        <path d="M38 54 L82 54" stroke={edge} strokeOpacity="0.45" strokeWidth="1" />
      </g>
    ),
    analyst: (
      <g {...common}>
        <path d="M41 36 L46 18 L53 35 M79 36 L74 18 L67 35" fill="none" stroke={metal} strokeWidth="5" />
        <path d="M60 22 L94 41 L94 79 L60 99 L26 79 L26 41 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M60 35 L82 47 L82 73 L60 85 L38 73 L38 47 Z" fill="#071b16" fillOpacity="0.65" stroke={edge} strokeWidth="1.2" />
        <path d="M42 60 Q60 42 78 60 Q60 78 42 60 Z" fill="none" stroke={core} strokeWidth="2.4" filter={glow} />
        <circle cx="60" cy="60" r="6.5" fill={core} filter={glow} />
        <path d="M60 22 L60 35 M26 41 L38 47 M94 41 L82 47 M26 79 L38 73 M94 79 L82 73 M60 99 L60 85" stroke={edge} strokeOpacity="0.55" strokeWidth="1.2" />
      </g>
    ),
    operator: (
      <g {...common}>
        <path d="M60 18 L99 34 L90 74 L60 103 L30 74 L21 34 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M29 42 L9 52 L27 61 M91 42 L111 52 L93 61" fill="none" stroke={metal} strokeWidth="5" />
        <path d="M60 35 L79 45 L73 69 L60 85 L47 69 L41 45 Z" fill="#071b16" fillOpacity="0.68" stroke={edge} strokeWidth="1.3" />
        <path d="M48 52 L60 45 L72 52 M48 64 L60 57 L72 64" fill="none" stroke={core} strokeWidth="3" filter={glow} />
        <circle cx="60" cy="74" r="4.5" fill={core} filter={glow} />
        <path d="M60 18 L60 35 M21 34 L41 45 M99 34 L79 45" stroke={edge} strokeOpacity="0.5" strokeWidth="1.1" />
      </g>
    ),
    specialist: (
      <g {...common}>
        <path d="M38 35 L44 17 L52 34 M82 35 L76 17 L68 34" fill="none" stroke={metal} strokeWidth="5" />
        <path d="M60 18 L91 34 L98 62 L82 90 L60 102 L38 90 L22 62 L29 34 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M60 32 L80 43 L85 62 L73 80 L60 88 L47 80 L35 62 L40 43 Z" fill="#071b16" fillOpacity="0.68" stroke={edge} strokeWidth="1.2" />
        <path d="M60 38 L60 62 L76 70 M60 62 L44 70 M60 62 L60 84" fill="none" stroke={core} strokeWidth="2.2" filter={glow} />
        <circle cx="60" cy="62" r="5.5" fill={core} filter={glow} />
        <circle cx="60" cy="38" r="2.6" fill="#e8fff5" />
        <circle cx="76" cy="70" r="2.6" fill="#e8fff5" />
        <circle cx="44" cy="70" r="2.6" fill="#e8fff5" />
        <path d="M22 62 L35 62 M98 62 L85 62 M29 34 L40 43 M91 34 L80 43" stroke={edge} strokeOpacity="0.5" strokeWidth="1.1" />
      </g>
    ),
    expert: (
      <g {...common}>
        <path d="M47 38 L50 13 L57 34 M73 38 L70 13 L63 34" fill="none" stroke={metal} strokeWidth="5.5" />
        <path d="M60 17 L87 31 L93 58 L80 88 L60 105 L40 88 L27 58 L33 31 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M25 46 L8 24 L34 42 M95 46 L112 24 L86 42" fill={metal} stroke={edge} strokeWidth="1.4" />
        <path d="M60 33 L80 46 L76 70 L60 90 L44 70 L40 46 Z" fill="#071b16" fillOpacity="0.7" stroke={edge} strokeWidth="1.2" />
        <path d="M60 44 L68 58 L60 80 L52 58 Z" fill={core} filter={glow} />
        <path d="M60 44 L60 17 M52 58 L40 46 M68 58 L80 46 M60 80 L60 105" stroke={edge} strokeOpacity="0.4" strokeWidth="1" />
      </g>
    ),
    elite: (
      <g {...common}>
        <path d="M45 37 L50 15 L57 35 M75 37 L70 15 L63 35 M60 28 L65 11 L70 29" fill="none" stroke={metal} strokeWidth="4.6" />
        <path d="M60 20 L91 36 L84 72 L60 102 L36 72 L29 36 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M30 42 L6 22 L25 52 L10 60 L34 64 M90 42 L114 22 L95 52 L110 60 L86 64" fill={metal} stroke={edge} strokeWidth="1.4" />
        <path d="M60 34 L79 46 L74 70 L60 88 L46 70 L41 46 Z" fill="#071b16" fillOpacity="0.7" stroke={edge} strokeWidth="1.2" />
        <path d="M49 70 L49 55 L55 55 L55 64 L60 64 L60 50 L65 50 L65 64 L71 64 L71 55 L77 55 L77 70 Z" fill={core} filter={glow} />
        <path d="M60 20 L60 34 M29 36 L41 46 M91 36 L79 46" stroke={edge} strokeOpacity="0.5" strokeWidth="1" />
      </g>
    ),
    master: (
      <g {...common}>
        <path d="M37 40 L37 16 L48 31 L60 11 L72 31 L83 16 L83 40" fill="none" stroke={metal} strokeWidth="5" />
        <path d="M60 18 L96 35 L91 74 L60 104 L29 74 L24 35 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M60 30 L81 42 L78 68 L60 88 L42 68 L39 42 Z" fill="#071b16" fillOpacity="0.72" stroke={edge} strokeWidth="1.2" />
        <ellipse cx="60" cy="60" rx="36" ry="13" fill="none" stroke={core} strokeWidth="1.8" strokeOpacity="0.9" transform="rotate(-18 60 60)" filter={glow} />
        <ellipse cx="60" cy="60" rx="13" ry="36" fill="none" stroke={core} strokeWidth="1.4" strokeOpacity="0.55" transform="rotate(18 60 60)" />
        <path d="M60 42 L72 60 L60 78 L48 60 Z" fill={core} filter={glow} />
        <circle cx="60" cy="60" r="4" fill="#06130e" />
      </g>
    ),
    grandmaster: (
      <g {...common}>
        <path d="M38 42 L34 15 L47 29 L60 6 L73 29 L86 15 L82 42" fill="none" stroke={metal} strokeWidth="5" />
        <path d="M60 8 L98 26 L106 60 L88 92 L60 112 L32 92 L14 60 L22 26 Z" fill="none" stroke={metal} strokeWidth="2" strokeOpacity="0.55" />
        <path d="M60 19 L92 35 L88 74 L60 101 L32 74 L28 35 Z" fill={metal} stroke={edge} strokeWidth="2" />
        <path d="M25 46 L6 34 L20 60 L6 86 L28 72 M95 46 L114 34 L100 60 L114 86 L92 72" fill={metal} stroke={edge} strokeWidth="1.4" />
        <path d="M60 32 L81 44 L78 68 L60 86 L42 68 L39 44 Z" fill="#071b16" fillOpacity="0.74" stroke={edge} strokeWidth="1.2" />
        <path d="M60 40 L72 60 L60 80 L48 60 Z" fill={core} filter={glow} />
        <path d="M60 25 L65 34 L60 40 L55 34 Z M60 80 L65 88 L60 99 L55 88 Z M37 60 L45 55 L45 65 Z M83 60 L75 55 L75 65 Z" fill="#e8fff5" />
        <circle cx="60" cy="60" r="4" fill="#06130e" />
        {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
          <circle key={angle} cx={60 + 47 * Math.cos((angle * Math.PI) / 180)} cy={60 + 47 * Math.sin((angle * Math.PI) / 180)} r="1.7" fill="#e8fff5" fillOpacity="0.85" />
        ))}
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
    <span className={`ctf-rank-emblem ctf-rank-emblem--${rank}${className ? ` ${className}` : ""}`} style={{ width: size, height: size }}>
      <svg viewBox="0 0 120 120" width={size} height={size} role="img" aria-label={`${rank} rank emblem`}>
        <EmblemDefs id={id} primary={palette.primary} secondary={palette.secondary} />
        <circle cx="60" cy="58" r="55" fill={`url(#${id}-halo)`} />
        <EmblemShape rank={rank} id={id} />
      </svg>
    </span>
  );
}

export function FirstBloodSigil({ size = 24, className = "" }: ArtProps) {
  const rawId = useId();
  const id = `fb-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-g`} x1="4" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#e8fff5" />
          <stop offset="0.45" stopColor="#13a9e3" />
          <stop offset="1" stopColor="#06ac6a" />
        </linearGradient>
      </defs>
      <path d="M16 3 C20 9 26 13 26 20 A10 10 0 1 1 6 20 C6 13 12 9 16 3 Z" fill={`url(#${id}-g)`} stroke="#e8fff5" strokeOpacity="0.55" strokeWidth="1.1" />
      <path d="M16 11 L20 19 L16 26 L12 19 Z" fill="#04120d" fillOpacity="0.75" />
      <path d="M16 15 L18 19 L16 22 L14 19 Z" fill="#e8fff5" />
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
  const paths: Record<string, ReactNode> = {
    SOLVE: <path d="M5 12.5 10 17.5 19.5 6.5" />,
    ATTEMPT: <path d="M4 12h4l2.5-6 3 12 2.5-6H20" />,
    ACHIEVEMENT: <path d="M12 3 14.6 8.4 20.5 9.2 16.2 13.4 17.3 19.3 12 16.5 6.7 19.3 7.8 13.4 3.5 9.2 9.4 8.4 12 3Z" />,
    RANK: <path d="M4 18 12 4l8 14-8-4-8 4Z" />,
    LEVEL: <path d="M5 18 12 5l7 13M6 13h12" />,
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
