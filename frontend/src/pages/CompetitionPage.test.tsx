import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDashboard: vi.fn(),
  getEventChallengeMetadata: vi.fn(),
  getChallenges: vi.fn(),
  getChallengeCategories: vi.fn(),
  getSubmissionHistory: vi.fn(),
}));

vi.mock("../api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 500;
  },
  api: mocks,
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    session: { user: { id: 2, username: "spectator", email: "spectator@example.ac.tz" }, is_administrator: false },
  }),
}));

import ChallengesPage from "./ChallengesPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function challenge(overrides: Record<string, unknown>) {
  return {
    id: 1,
    title: "Challenge",
    slug: "challenge",
    description: "Description",
    category: "Web Exploitation",
    difficulty: "EASY",
    points_mode: "FIXED",
    current_points: 100,
    first_blood_bonus_points: 25,
    solve_count: 0,
    attempt_count: 0,
    solved: false,
    ...overrides,
  };
}

describe("ChallengesPage", () => {
  it("shows metadata only for guests and never fetches protected challenges", async () => {
    mocks.getDashboard.mockResolvedValue({
      role: "GUEST",
      event: { slug: "kiut-ctf", name: "KIUT CTF" },
      leaderboard: { results: [], count: 0, frozen: false },
    });
    mocks.getEventChallengeMetadata.mockResolvedValue({
      event: { id: 1, slug: "kiut-ctf", name: "KIUT CTF" },
      results: [{ id: 7, title: "Warmup", category: "Web", difficulty: "EASY" }],
    });

    render(
      <MemoryRouter>
        <ChallengesPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Warmup")).toBeInTheDocument());
    expect(screen.getByRole("cell", { name: "Web" })).toBeInTheDocument();
    expect(screen.getByText(/Guest view shows challenge names, categories and difficulty only/)).toBeInTheDocument();
    expect(mocks.getChallenges).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: /Download/ })).not.toBeInTheDocument();
  });

  it("shows category completion statistics and filters and sorts challenges", async () => {
    mocks.getDashboard.mockResolvedValue({
      role: "CHALLENGER",
      event: { slug: "kiut-ctf", name: "KIUT CTF" },
      leaderboard: { results: [], count: 0, frozen: false },
    });
    mocks.getChallenges.mockResolvedValue({
      available: true,
      message: "Challenges are now available.",
      total: 3,
      challenges: [
        challenge({
          id: 1,
          title: "Layered Welcome",
          slug: "layered-welcome",
          category: "Miscellaneous",
          current_points: 100,
          solved: true,
          first_blood_at: "2026-12-27T10:05:00Z",
        }),
        challenge({ id: 2, title: "Base64 Warm-up", slug: "base64-warm-up", category: "Cryptography", current_points: 100, difficulty: "EASY" }),
        challenge({ id: 3, title: "SQL Blind Riddle", slug: "sql-blind-riddle", category: "Web Exploitation", current_points: 440, difficulty: "HARD" }),
      ],
    });
    mocks.getChallengeCategories.mockResolvedValue({
      results: [
        {
          order: 0,
          name: "Web Exploitation",
          description: "Web application flaws.",
          challenge_count: 1,
          solved_count: 0,
          completion_percent: 0,
          points_total: 440,
        },
        {
          order: 1,
          name: "Cryptography",
          description: "Ciphers and encoding.",
          challenge_count: 1,
          solved_count: 0,
          completion_percent: 0,
          points_total: 100,
        },
        {
          order: 2,
          name: "Miscellaneous",
          description: "General problem solving.",
          challenge_count: 1,
          solved_count: 1,
          completion_percent: 100,
          points_total: 100,
        },
      ],
    });

    render(
      <MemoryRouter>
        <ChallengesPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Layered Welcome")).toBeInTheDocument());
    expect(screen.getByText("1 of 3 solved · 3 challenges available")).toBeInTheDocument();
    const categoryGrid = screen.getByLabelText("Challenge categories");
    expect(within(categoryGrid).getByText("Web application flaws.")).toBeInTheDocument();
    expect(within(categoryGrid).getByText("1/1 solved · 100%")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "Base64" } });
    expect(screen.getByText("Base64 Warm-up")).toBeInTheDocument();
    expect(screen.queryByText("Layered Welcome")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "" } });

    fireEvent.click(within(categoryGrid).getByRole("button", { name: /Web Exploitation/ }));
    expect(screen.getByText("SQL Blind Riddle")).toBeInTheDocument();
    expect(screen.queryByText("Base64 Warm-up")).not.toBeInTheDocument();
    expect(screen.getByText(/0 of 1 completed/)).toBeInTheDocument();
    fireEvent.click(within(categoryGrid).getByRole("button", { name: /Web Exploitation/ }));

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "SOLVED" } });
    expect(screen.getByText("Layered Welcome")).toBeInTheDocument();
    expect(screen.queryByText("SQL Blind Riddle")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "ALL" } });

    fireEvent.change(screen.getByLabelText("Points"), { target: { value: "0-150" } });
    expect(screen.queryByText("SQL Blind Riddle")).not.toBeInTheDocument();
    expect(screen.getByText("Base64 Warm-up")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Points"), { target: { value: "ALL" } });

    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "POINTS_DESC" } });
    const list = screen.getByLabelText("Challenge list");
    const titles = within(list)
      .getAllByRole("link")
      .map((link) => link.querySelector("strong")?.textContent);
    expect(titles).toEqual(["SQL Blind Riddle", "Base64 Warm-up", "Layered Welcome"]);
    expect(screen.getByText("First Blood claimed")).toBeInTheDocument();
  });
});
