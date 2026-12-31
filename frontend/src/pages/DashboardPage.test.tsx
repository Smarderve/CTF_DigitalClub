import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardData, DashboardPerformance } from "../api/types";

const mocks = vi.hoisted(() => ({
  getDashboard: vi.fn(),
}));

vi.mock("../api/client", () => ({
  api: { getDashboard: mocks.getDashboard },
  ApiError: class ApiError extends Error {
    status = 0;
    code = "ERROR";
    details = {};
  },
}));

vi.mock("../components/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import DashboardPage from "./DashboardPage";

function performance(overrides: Partial<DashboardPerformance> = {}): DashboardPerformance {
  return {
    score: 425,
    solved: 3,
    released: 50,
    attempts: 7,
    correct_submissions: 3,
    incorrect_submissions: 3,
    duplicate_submissions: 1,
    not_accepted_submissions: 0,
    first_bloods: 1,
    position: 3,
    position_available: true,
    position_reason: null,
    progression: {
      xp: 280,
      level: 3,
      tier: { key: "initiate", label: "Initiate", min_xp: 0, description: "First steps into the arena." },
      level_xp: 55,
      level_xp_required: 150,
      level_xp_remaining: 95,
      level_start_xp: 225,
      level_end_xp: 375,
      level_progress_pct: 37,
      next_tier: {
        key: "analyst",
        label: "Analyst",
        min_xp: 300,
        description: "Reading systems.",
        xp_required: 300,
        xp_remaining: 20,
      },
    },
    insights: {
      categories: [
        { slug: "crypto", category: "Crypto", total: 6, solved: 1, percent: 17 },
        { slug: "web", category: "Web", total: 8, solved: 2, percent: 25 },
        { slug: "pwn", category: "Pwn", total: 0, solved: 0, percent: 0 },
        { slug: "forensic", category: "Forensic", total: 0, solved: 0, percent: 0 },
        { slug: "osint", category: "OSINT", total: 0, solved: 0, percent: 0 },
        { slug: "reversing", category: "Reversing", total: 0, solved: 0, percent: 0 },
        { slug: "quantum", category: "Quantum", total: 0, solved: 0, percent: 0 },
        { slug: "blockchain", category: "Blockchain", total: 0, solved: 0, percent: 0 },
      ],
      difficulties: [
        { difficulty: "EASY", total: 20, solved: 2, percent: 10 },
        { difficulty: "MEDIUM", total: 15, solved: 1, percent: 7 },
      ],
      first_blood_history: [
        {
          id: 1,
          challenge: { id: 9, title: "First Light", category: "Web", difficulty: "EASY" },
          points: 100,
          solved_at: new Date().toISOString(),
        },
      ],
      recent_points: [],
    },
    ...overrides,
  };
}

function challenge(id: number, title: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    title,
    category: "Crypto",
    difficulty: "MEDIUM",
    current_points: 250,
    solve_count: 2,
    first_blood_username: "earlybird",
    solved: false,
    published_at: new Date().toISOString(),
    is_new: true,
    recommendation_reason: "Explore a new category",
    ...extra,
  };
}

function dashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  const samePublicationTime = new Date().toISOString();
  return {
    role: "CHALLENGER",
    username: "arena_player",
    full_name: "Arena Player",
    avatar_url: null,
    account_status: "ACTIVE",
    public_listing_opt_out: false,
    university: { id: 1, name: "Kampala International University in Tanzania", short_name: "KIUT" },
    event: {
      id: 1,
      slug: "arena",
      name: "KIUT Cyber Competition",
      description: "",
      rules_text: "",
      state: "ACTIVE",
      timezone: "Africa/Dar_es_Salaam",
      registration_opens_at: null,
      registration_closes_at: null,
      starts_at: new Date().toISOString(),
      ends_at: new Date(Date.now() + 3600000).toISOString(),
      registration_open: false,
      registration_message: "",
      scoreboard_freeze_enabled: false,
    },
    registration: {
      id: 1,
      status: "APPROVED",
      audience: "COMPETITOR",
      verification_status: "VERIFIED",
      submitted_at: null,
      review_deadline_at: null,
      decision_reason: "",
      can_cancel: false,
    },
    approved: true,
    competition_status: "ACTIVE",
    competition_active: true,
    countdown_target: null,
    leaderboard: { results: [], count: 2, frozen: false },
    my_standing: null,
    hidden_from_standings: false,
    performance: performance(),
    announcements: [],
    official_announcements: [],
    onboarding: { role: "CHALLENGER", completed: true, completed_at: null },
    ticket: { available: true, message: "" },
    dashboard_message: "Compete, submit flags and track your progress.",
    challenges: { available: true, message: "Challenges are now available.", items: [] },
    recommended_challenges: [challenge(10, "Open Cipher")],
    new_challenges: [
      challenge(11, "Fresh Drop", { published_at: samePublicationTime }),
      challenge(12, "Second Drop", { published_at: samePublicationTime, is_new: false }),
    ],
    activity: [
      {
        id: "solve-1",
        type: "FIRST_BLOOD",
        title: "First Blood claimed",
        description: "First solver on First Light",
        challenge: { id: 9, title: "First Light", category: "Web", difficulty: "EASY" },
        points: 100,
        created_at: new Date().toISOString(),
      },
    ],
    ...overrides,
  };
}

function renderDashboard(data: DashboardData) {
  mocks.getDashboard.mockResolvedValue(data);
  return render(
    <MemoryRouter>
      <DashboardPage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("DashboardPage", () => {
  it("renders player identity, real performance, rank progression and discovery feeds", async () => {
    renderDashboard(dashboard());
    expect(await screen.findByRole("heading", { name: "Arena Player" })).toBeInTheDocument();
    expect(screen.getByText("Initiate")).toBeInTheDocument();
    expect(screen.getAllByText("Level 3").length).toBeGreaterThan(0);
    expect(screen.getByText("#03")).toBeInTheDocument();
    expect(screen.getByText("425 Competition Points")).toBeInTheDocument();
    expect(screen.getByText("280 XP")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();

    const recommended = screen.getByRole("heading", { name: "Recommended Challenges" }).closest("section") as HTMLElement;
    expect(within(recommended).getByText("Open Cipher")).toBeInTheDocument();
    expect(within(recommended).getByText("Explore a new category")).toBeInTheDocument();
    expect(within(recommended).getByText("First Blood: @earlybird")).toBeInTheDocument();

    const newest = screen.getByRole("heading", { name: "New Challenges" }).closest("section") as HTMLElement;
    expect(within(newest).getByText("Fresh Drop")).toBeInTheDocument();
    expect(within(newest).getByText("2 challenges released together · newest first")).toBeInTheDocument();

    expect(screen.getByText("First Blood claimed")).toBeInTheDocument();
    expect(screen.getByText("Category completion")).toBeInTheDocument();
    expect(screen.getByText("Quantum")).toBeInTheDocument();
    expect(screen.getByText("Blockchain")).toBeInTheDocument();
    expect(screen.getByText("First Blood history")).toBeInTheDocument();
  });

  it("shows empty progression and an honest zero-solve insight state", async () => {
    renderDashboard(
      dashboard({
        performance: performance({
          score: 0,
          solved: 0,
          attempts: 0,
          correct_submissions: 0,
          incorrect_submissions: 0,
          duplicate_submissions: 0,
          first_bloods: 0,
          position: 1,
          progression: {
            ...performance().progression,
            xp: 0,
            level: 1,
            level_xp: 0,
            level_xp_required: 100,
            level_xp_remaining: 100,
            level_start_xp: 0,
            level_end_xp: 100,
            level_progress_pct: 0,
          },
          insights: { ...performance().insights, categories: [], difficulties: [], first_blood_history: [] },
        }),
        activity: [],
      }),
    );
    expect(await screen.findByText("Personal insights appear after your first solve. Your progression rank is already tracking.")).toBeInTheDocument();
    expect(screen.getByText("No activity yet. Open a recommended challenge to start your trail.")).toBeInTheDocument();
    expect(screen.getByText("#01")).toBeInTheDocument();
  });

  it("keeps private stats visible when standings are frozen and explains hidden public position", async () => {
    renderDashboard(
      dashboard({
        performance: performance({ position: null, position_available: false, position_reason: "FROZEN" }),
        leaderboard: { results: [], count: 0, frozen: true },
      }),
    );
    expect(await screen.findByText("Public standings are frozen.")).toBeInTheDocument();
    expect(screen.getByText("Frozen")).toBeInTheDocument();
    expect(screen.getByText("425 Competition Points")).toBeInTheDocument();
    expect(screen.getByText("First Blood claimed")).toBeInTheDocument();
    cleanup();

    renderDashboard(
      dashboard({
        performance: performance({ position: null, position_available: false, position_reason: "HIDDEN" }),
        public_listing_opt_out: true,
        hidden_from_standings: true,
      }),
    );
    expect(await screen.findByText("You are hidden from public standings.")).toBeInTheDocument();
    expect(screen.getByText("Hidden")).toBeInTheDocument();
    expect(screen.getByText("425 Competition Points")).toBeInTheDocument();
  });

  it("shows a pending competitor as active without approval waiting messages", async () => {
    renderDashboard(
      dashboard({
        approved: false,
        challenge_access: true,
        performance: undefined,
        registration: {
          id: 1,
          status: "UNDER_REVIEW",
          audience: "COMPETITOR",
          verification_status: "UNVERIFIED",
          submitted_at: null,
          review_deadline_at: null,
          decision_reason: "",
          can_cancel: true,
        },
        dashboard_message: "Compete, submit flags and track your progress.",
        challenges: { available: true, message: "Challenges are now available.", items: [] },
      }),
    );
    expect(await screen.findByRole("heading", { name: "Arena Player" })).toBeInTheDocument();
    expect(screen.getByText("Competition access")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Competitor" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Application details" }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/wait.*approv/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/registration is approved/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/challenge access opens/i)).not.toBeInTheDocument();
  });

  it("renders the guest view without personal performance or challenge feeds", async () => {
    renderDashboard(
      dashboard({
        role: "GUEST",
        performance: undefined,
        recommended_challenges: undefined,
        new_challenges: undefined,
        activity: undefined,
        challenges: undefined,
        registration: {
          id: 2,
          status: "APPROVED",
          audience: "GUEST",
          verification_status: "VERIFIED",
          submitted_at: null,
          review_deadline_at: null,
          decision_reason: "",
          can_cancel: false,
        },
      }),
    );
    expect(await screen.findByText("Guest access")).toBeInTheDocument();
    expect(screen.getByText("Competition standings")).toBeInTheDocument();
    expect(screen.queryByText("Recommended Challenges")).not.toBeInTheDocument();
    expect(screen.queryByText("Recent Activity")).not.toBeInTheDocument();
    expect(screen.queryByText("Player performance")).not.toBeInTheDocument();
  });
});
