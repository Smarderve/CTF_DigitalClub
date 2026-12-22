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
  it("exposes three real themes and accents", () => {
    expect(THEMES.map((theme) => theme.id)).toEqual(["clean", "fresh", "ocean"]);
    expect(ACCENTS.map((accent) => accent.id)).toEqual(["default", "green", "blue"]);
    for (const theme of THEMES) {
      expect(theme.preview.page).toBeTruthy();
      expect(theme.preview.nav).toBeTruthy();
      expect(theme.preview.surface).toBeTruthy();
      expect(theme.preview.contentText).toBeTruthy();
    }
  });

  it("applies and persists theme, accent, text, motion and contrast in one store", () => {
    updatePreferences({
      theme: "ocean",
      accent: "blue",
      textScale: "large",
      motion: "reduced",
      contrast: "high",
    });
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("ocean");
    expect(root.dataset.motion).toBe("reduced");
    expect(root.dataset.contrast).toBe("high");
    expect(root.style.fontSize).toBe("18px");
    expect(root.style.getPropertyValue("--accent")).toBe("19 169 227");
    const stored = JSON.parse(window.localStorage.getItem("kiut-preferences-v1") ?? "{}");
    expect(stored).toEqual({
      theme: "ocean",
      accent: "blue",
      textScale: "large",
      motion: "reduced",
      contrast: "high",
    });

    setTheme("clean");
    setAccent("green");
    expect(root.dataset.theme).toBe("clean");
    expect(root.style.getPropertyValue("--accent")).toBe("6 172 106");
  });

  it("resets back to the default preferences", () => {
    updatePreferences({ theme: "clean", accent: "green", textScale: "compact" });
    resetPreferences();
    applyPreferences(DEFAULT_PREFERENCES);
    const root = document.documentElement;
    expect(root.dataset.theme).toBe("fresh");
    expect(root.dataset.motion).toBe("system");
    expect(root.dataset.contrast).toBe("normal");
    expect(root.style.fontSize).toBe("16px");
    expect(root.style.getPropertyValue("--accent")).toBe("");
  });
});
