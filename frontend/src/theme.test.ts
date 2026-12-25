import { afterEach, describe, expect, it } from "vitest";
import {
  ACCENTS,
  DEFAULT_PREFERENCES,
  THEMES,
  resetPreferences,
  updatePreferences,
  applyPreferences,
  setAccent,
  setTheme,
} from "./theme";

afterEach(() => {
  resetPreferences();
  window.localStorage.clear();
});

describe("appearance preferences", () => {
  it("exposes exactly three light themes, three black-based dark themes and official accents", () => {
    expect(THEMES.map((theme) => theme.id)).toEqual([
      "pure-white",
      "soft-white",
      "cool-white",
      "true-black",
      "charcoal-black",
      "deep-black",
    ]);
    expect(THEMES.filter((theme) => theme.scheme === "light")).toHaveLength(3);
    expect(THEMES.filter((theme) => theme.scheme === "dark")).toHaveLength(3);
    expect(ACCENTS.map((accent) => accent.id)).toEqual(["default", "green", "blue"]);
    for (const theme of THEMES) {
      for (const token of ["page", "sidebar", "header", "surface", "elevated", "input", "border", "text", "muted", "brandGreen", "brandBlue", "activeBg", "activeText", "primary", "primaryText", "secondary", "secondaryText"] as const) {
        expect(theme.preview[token], `${theme.id}.${token}`).toBeTruthy();
      }
      expect(theme.preview.brandGreen).toBe("#06AC6A");
      expect(theme.preview.brandBlue).toBe("#13A9E3");
    }
    expect(THEMES.find((theme) => theme.id === "pure-white")?.preview.page).toBe("#FFFFFF");
    expect(THEMES.find((theme) => theme.id === "true-black")?.preview.page).toBe("#000000");
    expect(THEMES.find((theme) => theme.id === "charcoal-black")?.preview.page).toBe("#101010");
  });

  it("applies and persists theme, accent, text, motion and contrast in one store", () => {
    updatePreferences({
      theme: "deep-black",
      accent: "blue",
      textScale: "large",
      motion: "reduced",
      contrast: "high",
    });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("deep-black");
    expect(root.dataset.themeScheme).toBe("dark");
    expect(root.dataset.motion).toBe("reduced");
    expect(root.dataset.contrast).toBe("high");
    expect(root.style.fontSize).toBe("18px");
    expect(root.style.getPropertyValue("--accent")).toBe("19 169 227");
    expect(root.style.getPropertyValue("--brand-green")).toBe("");
    expect(root.style.getPropertyValue("--brand-blue")).toBe("");
    expect(root.style.getPropertyValue("--accent-ink")).toBe("4 26 36");
    const stored = JSON.parse(window.localStorage.getItem("kiut-preferences-v1") ?? "{}");
    expect(stored).toEqual({
      theme: "deep-black",
      accent: "blue",
      textScale: "large",
      motion: "reduced",
      contrast: "high",
    });

    setTheme("pure-white");
    setAccent("green");
    expect(root.dataset.theme).toBe("pure-white");
    expect(root.dataset.themeScheme).toBe("light");
    expect(root.style.getPropertyValue("--accent")).toBe("6 172 106");
  });

  it("resets back to the default preferences", () => {
    updatePreferences({ theme: "true-black", accent: "green", textScale: "compact" });
    resetPreferences();
    applyPreferences(DEFAULT_PREFERENCES);
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("pure-white");
    expect(root.dataset.motion).toBe("system");
    expect(root.dataset.contrast).toBe("normal");
    expect(root.style.fontSize).toBe("16px");
    expect(root.style.getPropertyValue("--accent")).toBe("");
  });
});
