import { useSyncExternalStore } from "react";

export type Theme =
  | "pure-white"
  | "soft-white"
  | "cool-white"
  | "true-black"
  | "charcoal-black"
  | "deep-black";
export type ThemeScheme = "light" | "dark";
export type Accent = "default" | "green" | "blue";
export type TextScale = "compact" | "default" | "large";
export type MotionPreference = "system" | "reduced";
export type ContrastPreference = "normal" | "high";

export const BRAND_GREEN = "#06AC6A";
export const BRAND_BLUE = "#13A9E3";

export interface Preferences {
  theme: Theme;
  accent: Accent;
  textScale: TextScale;
  motion: MotionPreference;
  contrast: ContrastPreference;
}

export interface ThemePreviewTokens {
  page: string;
  sidebar: string;
  header: string;
  surface: string;
  elevated: string;
  input: string;
  border: string;
  lineStrong: string;
  text: string;
  muted: string;
  brandGreen: string;
  brandBlue: string;
  activeBg: string;
  activeText: string;
  primary: string;
  primaryText: string;
  secondary: string;
  secondaryText: string;
}

export const THEMES: Array<{
  id: Theme;
  label: string;
  scheme: ThemeScheme;
  detail: string;
  preview: ThemePreviewTokens;
}> = [
  {
    id: "pure-white",
    label: "Pure White",
    scheme: "light",
    detail: "White canvas and white cards with fine neutral borders",
    preview: {
      page: "#FFFFFF",
      sidebar: "#FFFFFF",
      header: "#FFFFFF",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      input: "#FFFFFF",
      border: "#DCE2E7",
      lineStrong: "#BCC7D0",
      text: "#081018",
      muted: "#56636F",
      brandGreen: BRAND_GREEN,
      brandBlue: BRAND_BLUE,
      activeBg: "#E8F7F0",
      activeText: "#047A4A",
      primary: BRAND_GREEN,
      primaryText: "#041811",
      secondary: "#FFFFFF",
      secondaryText: "#1A2A36",
    },
  },
  {
    id: "soft-white",
    label: "Soft White",
    scheme: "light",
    detail: "Soft neutral canvas with brighter raised white surfaces",
    preview: {
      page: "#F2F4F5",
      sidebar: "#FAFBFC",
      header: "#FFFFFF",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      input: "#FFFFFF",
      border: "#D6DDE3",
      lineStrong: "#B4C0C9",
      text: "#081018",
      muted: "#52606B",
      brandGreen: BRAND_GREEN,
      brandBlue: BRAND_BLUE,
      activeBg: "#DCF3E8",
      activeText: "#047A4A",
      primary: BRAND_GREEN,
      primaryText: "#041811",
      secondary: "#FFFFFF",
      secondaryText: "#1A2A36",
    },
  },
  {
    id: "cool-white",
    label: "Cool White",
    scheme: "light",
    detail: "Cool-tinted white canvas with bright white content",
    preview: {
      page: "#ECF4FA",
      sidebar: "#F7FBFE",
      header: "#FAFDFF",
      surface: "#FFFFFF",
      elevated: "#FFFFFF",
      input: "#F8FCFF",
      border: "#D0E0EC",
      lineStrong: "#A9C2D5",
      text: "#071824",
      muted: "#4C6374",
      brandGreen: BRAND_GREEN,
      brandBlue: BRAND_BLUE,
      activeBg: "#E0F5EC",
      activeText: "#047A4A",
      primary: BRAND_GREEN,
      primaryText: "#041811",
      secondary: "#FFFFFF",
      secondaryText: "#122B3A",
    },
  },
  {
    id: "true-black",
    label: "True Black",
    scheme: "dark",
    detail: "Pure black canvas with visible deep-black elevation",
    preview: {
      page: "#000000",
      sidebar: "#080808",
      header: "#0E0E0E",
      surface: "#0C0C0C",
      elevated: "#181818",
      input: "#080808",
      border: "#2E2E2E",
      lineStrong: "#4A4A4A",
      text: "#FFFFFF",
      muted: "#B3B3B3",
      brandGreen: BRAND_GREEN,
      brandBlue: BRAND_BLUE,
      activeBg: "#0F3A2A",
      activeText: "#7EDDB0",
      primary: BRAND_GREEN,
      primaryText: "#041811",
      secondary: "#181818",
      secondaryText: "#F2F2F2",
    },
  },
  {
    id: "charcoal-black",
    label: "Charcoal Black",
    scheme: "dark",
    detail: "Deep charcoal base with clearly separated elevated surfaces",
    preview: {
      page: "#101010",
      sidebar: "#161616",
      header: "#1B1B1B",
      surface: "#181818",
      elevated: "#262626",
      input: "#141414",
      border: "#383838",
      lineStrong: "#5A5A5A",
      text: "#F7F7F7",
      muted: "#C2C2C2",
      brandGreen: BRAND_GREEN,
      brandBlue: BRAND_BLUE,
      activeBg: "#143A2A",
      activeText: "#82DCB7",
      primary: BRAND_GREEN,
      primaryText: "#041811",
      secondary: "#242424",
      secondaryText: "#F4F4F4",
    },
  },
  {
    id: "deep-black",
    label: "Deep Black",
    scheme: "dark",
    detail: "Very dark black with a subtle green undertone",
    preview: {
      page: "#040A07",
      sidebar: "#070E0B",
      header: "#0D1A14",
      surface: "#0A140F",
      elevated: "#16261D",
      input: "#08110C",
      border: "#24382C",
      lineStrong: "#3E5A48",
      text: "#F4F8F5",
      muted: "#A9BFB2",
      brandGreen: BRAND_GREEN,
      brandBlue: BRAND_BLUE,
      activeBg: "#103826",
      activeText: "#7EDDB0",
      primary: BRAND_GREEN,
      primaryText: "#041811",
      secondary: "#13241B",
      secondaryText: "#EFF6F1",
    },
  },
];

export const ACCENTS: Array<{ id: Accent; label: string; hex: string | null }> = [
  { id: "default", label: "Theme default", hex: null },
  { id: "green", label: "KIUT Green", hex: BRAND_GREEN },
  { id: "blue", label: "Digital Club Blue", hex: BRAND_BLUE },
];

export const TEXT_SCALE: Record<TextScale, string> = {
  compact: "14px",
  default: "16px",
  large: "18px",
};

export const DEFAULT_PREFERENCES: Preferences = {
  theme: "pure-white",
  accent: "default",
  textScale: "default",
  motion: "system",
  contrast: "normal",
};

const STORAGE_KEY = "kiut-preferences-v1";
const LEGACY_THEME_KEY = "kiut-ctf-theme";
const legacyThemeIds: Record<string, Theme> = {
  clean: "pure-white",
  fresh: "soft-white",
  ocean: "cool-white",
  night: "true-black",
};
const listeners = new Set<() => void>();

function normalizeTheme(value: unknown): Theme {
  if (typeof value === "string") {
    if (THEMES.some((theme) => theme.id === value)) return value as Theme;
    if (value in legacyThemeIds) return legacyThemeIds[value];
  }
  return DEFAULT_PREFERENCES.theme;
}

function isAccent(value: unknown): value is Accent {
  return value === "default" || value === "green" || value === "blue";
}

function normalizePreferences(input: Partial<Preferences> | null | undefined): Preferences {
  return {
    theme: normalizeTheme(input?.theme),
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
        theme: normalizeTheme(legacy),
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
    "--accent-ink",
    "--focus-ring",
  ];
  for (const name of props) root.style.removeProperty(name);
  if (accent === "green") {
    root.style.setProperty("--accent", "6 172 106");
    root.style.setProperty("--accent-hover", "5 152 94");
    root.style.setProperty("--accent-ink", "4 24 17");
    root.style.setProperty("--focus-ring", "6 172 106");
  } else if (accent === "blue") {
    root.style.setProperty("--accent", "19 169 227");
    root.style.setProperty("--accent-hover", "13 141 190");
    root.style.setProperty("--accent-ink", "4 26 36");
    root.style.setProperty("--focus-ring", "19 169 227");
  }
}

export function applyPreferences(preferences: Preferences) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const theme = THEMES.find((entry) => entry.id === preferences.theme) ?? THEMES[0];
  root.dataset.theme = theme.id;
  root.dataset.themeScheme = theme.scheme;
  root.dataset.contrast = preferences.contrast;
  root.dataset.motion = preferences.motion;
  root.style.fontSize = TEXT_SCALE[preferences.textScale];
  root.style.colorScheme = theme.scheme;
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
