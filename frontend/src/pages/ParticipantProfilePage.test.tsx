import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicParticipantProfile } from "../api/types";

const mocks = vi.hoisted(() => ({
  getParticipantProfile: vi.fn(),
}));

vi.mock("../api/client", () => ({
  api: { getParticipantProfile: mocks.getParticipantProfile },
  ApiError: class ApiError extends Error {
    status = 0;
    code = "ERROR";
    details = {};
  },
}));

vi.mock("../components/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ session: { user: { username: "viewer" } } }),
}));

import ParticipantProfilePage from "./ParticipantProfilePage";

function profile(overrides: Partial<PublicParticipantProfile> = {}): PublicParticipantProfile {
  return {
    username: "progress_player",
    full_name: "Progress Player",
    avatar_url: null,
    university: { short_name: "KIUT", name: "Kampala International University in Tanzania" },
    participation_category: "Challenger",
    event: { name: "KIUT Cyber Competition", slug: "arena" },
    standing: { rank: 4, points: 1850, solves: 8, first_bloods: 1 },
    progression: {
      xp: 2450,
      level: 12,
      tier: { key: "elite", label: "Elite", min_xp: 5000, description: "Consistent high-level performance." },
      level_xp: 175,
      level_xp_required: 375,
      level_xp_remaining: 200,
      level_start_xp: 2275,
      level_end_xp: 2650,
      level_progress_pct: 47,
      next_tier: {
        key: "master",
        label: "Master",
        min_xp: 8000,
        description: "Deep command.",
        xp_required: 8000,
        xp_remaining: 5550,
      },
    },
    competition: {
      position: 4,
      points: 1850,
      solved: 8,
      flags_submitted: 12,
      first_bloods: 1,
      frozen: false,
    },
    first_blood_achievements: [
      {
        id: 9,
        achievement: "FIRST_BLOOD",
        title: "First Blood",
        challenge: { id: 9, title: "First Light", category: "Web Exploitation", difficulty: "EASY" },
        solved_at: "2026-12-28T10:00:00Z",
        competition_points: 100,
      },
    ],
    achievement_history: [
      {
        id: "achievement-first-blood-9",
        type: "FIRST_BLOOD",
        achievement: "FIRST_BLOOD",
        title: "First Blood",
        description: "First solver on First Light.",
        created_at: "2026-12-28T10:00:00Z",
      },
      {
        id: "level-2-9",
        type: "LEVEL",
        achievement: "LEVEL_2",
        title: "Reached level 2",
        description: "Total progression XP is now 100.",
        created_at: "2026-12-28T10:00:00Z",
      },
    ],
    profile_listed: true,
    generated_at: "2026-12-28T10:05:00Z",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ParticipantProfilePage", () => {
  it("shows independent progression and competition panels with real achievements", async () => {
    mocks.getParticipantProfile.mockResolvedValue(profile());
    render(
      <MemoryRouter initialEntries={["/participants/progress_player"]}>
        <Routes>
          <Route path="/participants/:username" element={<ParticipantProfilePage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Progress Player" })).toBeInTheDocument();
    const progression = screen.getByRole("region", { name: "Elite" });
    expect(within(progression).getByText("Player progression")).toBeInTheDocument();
    expect(within(progression).getByText("Level 12")).toBeInTheDocument();
    expect(within(progression).getByText("2,450 total XP")).toBeInTheDocument();
    expect(within(progression).getByText(/Progress to Level 13 · 200 XP remaining/)).toBeInTheDocument();
    expect(within(progression).getByText(/Next tier: Master · 5550 XP remaining/)).toBeInTheDocument();

    const competition = screen.getByRole("region", { name: "#4" });
    expect(within(competition).getByText("Competition position")).toBeInTheDocument();
    expect(within(competition).getByText("1,850 Competition Points")).toBeInTheDocument();
    expect(within(competition).getByRole("link", { name: /View leaderboard/ })).toHaveAttribute("href", "/leaderboard");
    expect(within(competition).getByText("12")).toBeInTheDocument();

    expect(screen.getByRole("heading", { name: "First Blood achievements" })).toBeInTheDocument();
    expect(screen.getAllByText("First Light").length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Achievement history" })).toBeInTheDocument();
    expect(screen.getByText("Reached level 2")).toBeInTheDocument();
  });

  it("handles frozen standings without losing progression", async () => {
    mocks.getParticipantProfile.mockResolvedValue(
      profile({
        standing: null,
        competition: { position: null, points: null, solved: 8, flags_submitted: 12, first_bloods: 1, frozen: true },
      }),
    );
    render(
      <MemoryRouter initialEntries={["/participants/progress_player"]}>
        <Routes>
          <Route path="/participants/:username" element={<ParticipantProfilePage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "Not listed" })).toBeInTheDocument();
    expect(screen.getByText("Public standings are frozen")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Elite" })).toBeInTheDocument();
    expect(screen.getByText("2,450 total XP")).toBeInTheDocument();
  });
});
