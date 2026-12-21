import { useSyncExternalStore } from "react";

export type Theme = "clean" | "night";

const STORAGE_KEY = "kiut-ctf-theme";
const listeners = new Set<() => void>();

function readInitialTheme(): Theme {
  if (typeof window === "undefined") return "clean";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "night" || saved === "clean") return saved;
  } catch {
    // Storage can be unavailable; fall back to the document state.
  }
  if (typeof document !== "undefined" && document.documentElement.dataset.theme === "night") {
    return "night";
  }
  return "clean";
}

let currentTheme: Theme = readInitialTheme();

function applyTheme(theme: Theme) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // The theme still applies for this visit when storage is unavailable.
  }
}

export function setTheme(theme: Theme) {
  if (theme === currentTheme) {
    applyTheme(theme);
    return;
  }
  currentTheme = theme;
  applyTheme(theme);
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key !== STORAGE_KEY) return;
    const next: Theme = event.newValue === "night" ? "night" : "clean";
    if (next === currentTheme) return;
    currentTheme = next;
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = next;
    }
    listeners.forEach((listener) => listener());
  });
}

export function useTheme() {
  const theme = useSyncExternalStore(
    subscribe,
    () => currentTheme,
    () => "clean" as Theme,
  );
  return { theme, setTheme, isDark: theme === "night" };
}
