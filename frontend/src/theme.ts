import { useSyncExternalStore } from "react";

export type Theme = "clean" | "fresh" | "ocean";
export type Accent = "default" | "green" | "blue";
export type TextScale = "compact" | "default" | "large";
export type MotionPreference = "system" | "reduced";
export type ContrastPreference = "normal" | "high";

export interface Preferences {
  theme: Theme;
  accent: Accent;
  textScale: TextScale;
  motion: MotionPreference;
  contrast: ContrastPreference;
}

export interface ThemePreviewTokens {
  page: string;
  surface: string;
  nav: string;
  border: string;
  text: string;
  muted: string;
  contentText: string;
  contentMuted: string;
  accent: string;
  accentFg: string;
}

export const THEMES: Array<{
  id: Theme;
  label: string;
  preview: ThemePreviewTokens;
}> = [
  {
    id: "clean",
    label: "Digital Club",
    preview: {
      page: "#FFFFFF",
      surface: "#FFFFFF",
      nav: "#F5FBFF",
      border: "#13A9E3",
      text: "#06AC6A",
      muted: "#13A9E3",
      contentText: "#0C141C",
      contentMuted: "#6E7B87",
      accent: "#06AC6A",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "fresh",
    label: "Green Field",
    preview: {
      page: "#EBFAF4",
      surface: "#FFFFFF",
      nav: "#EBF8FD",
      border: "#A8E2F7",
      text: "#047A4A",
      muted: "#13A9E3",
      contentText: "#0C141C",
      contentMuted: "#6E7B87",
      accent: "#06AC6A",
      accentFg: "#FFFFFF",
    },
  },
  {
    id: "ocean",
    label: "Digital Blue",
    preview: {
      page: "#ECF7FD",
      surface: "#FFFFFF",
      nav: "#13A9E3",
      border: "#13A9E3",
      text: "#FFFFFF",
      muted: "#D9F3FD",
      contentText: "#08658E",
      contentMuted: "#6E7B87",
      accent: "#FFFFFF",
      accentFg: "#13A9E3",
    },
  },
];

export const ACCENTS: Array<{ id: Accent; label: string; hex: string | null }> = [
  { id: "default", label: "Theme default", hex: null },
  { id: "green", label: "KIUT Green", hex: "#06AC6A" },
  { id: "blue", label: "Digital Club Blue", hex: "#13A9E3" },
];

export const TEXT_SCALE: Record<TextScale, string> = {
  compact: "14px",
  default: "16px",
  large: "18px",
};

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "fresh",
  accent: "default",
  textScale: "default",
  motion: "system",
  contrast: "normal",
};

const STORAGE_KEY = "kiut-preferences-v1";
const LEGACY_THEME_KEY = "kiut-ctf-theme";
const listeners = new Set<() => void>();

function isTheme(value: unknown): value is Theme {
  return value === "clean" || value === "fresh" || value === "ocean";
}

function isAccent(value: unknown): value is Accent {
  return value === "default" || value === "green" || value === "blue";
}

function normalizePreferences(input: Partial<Preferences> | null | undefined): Preferences {
  return {
    theme: isTheme(input?.theme) ? input.theme : DEFAULT_PREFERENCES.theme,
    accent: isAccent(input?.accent) ? input.accent : DEFAULT_PREFERENCES.accent,
    textScale:
      input?.textScale === "compact" || input?.textScale === "large"
        ? input.textScale
        : "default",
    motion: input?.motion === "reduced" ? "reduced" : "system",
    contrast: input?.contrast === "high" ? "high" : "normal",
  };
}

function readPreferences(): Preferences {
  if (typeof window === "undefined") return { ...DEFAULT_PREFERENCES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) return normalizePreferences(JSON.parse(raw) as Partial<Preferences>);
    const legacy = window.localStorage.getItem(LEGACY_THEME_KEY);
    if (legacy) {
      const migrated: Preferences = {
        ...DEFAULT_PREFERENCES,
        // The previous two-theme setting is mapped into the three approved themes.
        theme: legacy === "night" ? "ocean" : "clean",
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(migrated));
      return migrated;
    }
  } catch {
    // Storage can be unavailable; use the defaults for this visit.
  }
  return { ...DEFAULT_PREFERENCES };
}

function applyAccent(accent: Accent) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const props = [
    "--accent",
    "--accent-hover",
    "--brand-green",
    "--brand-green-hover",
    "--brand-green-soft",
    "--green-ink",
    "--focus-ring",
  ];
  for (const name of props) root.style.removeProperty(name);
  if (accent === "green") {
    root.style.setProperty("--accent", "6 172 106");
    root.style.setProperty("--accent-hover", "5 152 94");
    root.style.setProperty("--brand-green", "6 172 106");
    root.style.setProperty("--brand-green-hover", "5 152 94");
    root.style.setProperty("--brand-green-soft", "232 247 240");
    root.style.setProperty("--green-ink", "4 122 74");
    root.style.setProperty("--focus-ring", "6 172 106");
  } else if (accent === "blue") {
    root.style.setProperty("--accent", "19 169 227");
    root.style.setProperty("--accent-hover", "13 141 190");
    root.style.setProperty("--brand-green", "19 169 227");
    root.style.setProperty("--brand-green-hover", "13 141 190");
    root.style.setProperty("--brand-green-soft", "232 246 253");
    root.style.setProperty("--green-ink", "8 101 142");
    root.style.setProperty("--focus-ring", "19 169 227");
  }
}

export function applyPreferences(preferences: Preferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.theme = preferences.theme;
  root.dataset.contrast = preferences.contrast;
  root.dataset.motion = preferences.motion;
  root.style.fontSize = TEXT_SCALE[preferences.textScale];
  root.style.colorScheme = "light";
  applyAccent(preferences.accent);
}

let currentPreferences: Preferences = readPreferences();
applyPreferences(currentPreferences);

function savePreferences(next: Preferences) {
  currentPreferences = next;
  applyPreferences(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // The preference still applies for this visit when storage is unavailable.
  }
  listeners.forEach((listener) => listener());
}

export function initPreferences() {
  applyPreferences(currentPreferences);
}

export function updatePreferences(patch: Partial<Preferences>) {
  savePreferences(normalizePreferences({ ...currentPreferences, ...patch }));
}

export function resetPreferences() {
  savePreferences({ ...DEFAULT_PREFERENCES });
}

export function setTheme(theme: Theme) {
  updatePreferences({ theme });
}

export function setAccent(accent: Accent) {
  updatePreferences({ accent });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY && event.key !== LEGACY_THEME_KEY) return;
    currentPreferences = readPreferences();
    applyPreferences(currentPreferences);
    listeners.forEach((listener) => listener());
  });
}

export function usePreferences() {
  const preferences = useSyncExternalStore(
    subscribe,
    () => currentPreferences,
    () => DEFAULT_PREFERENCES,
  );
  return {
    preferences,
    update: updatePreferences,
    setTheme,
    setAccent,
    reset: resetPreferences,
  };
}

export function useTheme() {
  const { preferences, setTheme: changeTheme } = usePreferences();
  return { theme: preferences.theme, setTheme: changeTheme };
}
