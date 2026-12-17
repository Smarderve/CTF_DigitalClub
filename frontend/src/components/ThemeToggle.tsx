import { useEffect, useState } from "react";

type Theme = "clean" | "night";

function currentTheme(): Theme {
  if (typeof document === "undefined") return "clean";
  return document.documentElement.dataset.theme === "night" ? "night" : "clean";
}

export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => currentTheme());
  const isDark = theme === "night";

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("kiut-ctf-theme", theme);
    } catch {
      // Storage can be unavailable in private browsing; the theme still applies for this visit.
    }
  }, [theme]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      title={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="theme-toggle"
      onClick={() => setTheme((value) => (value === "night" ? "clean" : "night"))}
    >
      {isDark ? (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5Z" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2.2M12 19.8V22M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2 12h2.2M19.8 12H22M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
        </svg>
      )}
    </button>
  );
}
