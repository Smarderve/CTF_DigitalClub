import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { AchievementBadge, CategoryGlyph, FirstBloodSigil, RankEmblem, type AchievementVariant } from "./DashboardArt";

const RANKS = ["initiate", "analyst", "operator", "specialist", "expert", "elite", "master", "grandmaster"];
const CATEGORIES = [
  "Web Exploitation",
  "Cryptography",
  "Digital Forensics",
  "OSINT",
  "Reverse Engineering",
  "Binary Exploitation (Pwn)",
  "Steganography",
  "Miscellaneous",
  "Mobile Security",
  "Hardware and IoT",
  "Network Security",
  "Cloud Security",
  "Malware Analysis",
  "Incident Response / DFIR",
  "Blockchain Security",
];
const ACHIEVEMENTS: AchievementVariant[] = ["first-blood", "trophy", "medal", "star", "shield", "crown", "flag", "target"];

afterEach(cleanup);

describe("Digital Club competition artwork", () => {
  it("renders every rank with its own accessible emblem and distinct artwork markup", () => {
    const markup = new Set<string>();
    RANKS.forEach((rank) => {
      const { container, unmount } = render(<RankEmblem rank={rank} size={96} />);
      expect(screen.getByRole("img", { name: `${rank} rank emblem` })).toBeInTheDocument();
      markup.add(container.innerHTML);
      unmount();
    });
    expect(markup.size).toBe(8);
  });

  it("renders all achievement variants and the First Blood crest", () => {
    ACHIEVEMENTS.forEach((variant) => {
      const { unmount } = render(<AchievementBadge variant={variant} />);
      expect(screen.getByRole("img", { name: `${variant.replace("-", " ")} achievement badge` })).toBeInTheDocument();
      unmount();
    });
    const { container } = render(<FirstBloodSigil size={24} />);
    expect(container.querySelectorAll("svg")).toHaveLength(1);
    expect(container.querySelectorAll("linearGradient")).toHaveLength(2);
  });

  it("renders a glyph for every canonical challenge category", () => {
    CATEGORIES.forEach((category) => {
      const { container, unmount } = render(<CategoryGlyph category={category} />);
      expect(container.querySelectorAll("svg path").length).toBeGreaterThan(0);
      unmount();
    });
  });
});
