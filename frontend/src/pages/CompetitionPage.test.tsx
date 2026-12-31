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
    session: { user: { id: 2, username: "spectator", email: "spectator@example.ac.ke" }, is_administrator: false },
  }),
}));

import ChallengesPage from "./ChallengesPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const officialCategories = [
  ["crypto", "Crypto"],
  ["web", "Web"],
  ["pwn", "Pwn"],
  ["forensic", "Forensic"],
  ["osint", "OSINT"],
  ["reversing", "Reversing"],
  ["quantum", "Quantum"],
  ["blockchain", "Blockchain"],
] as const;

function challenge(overrides: Record<string, unknown>) {
  return {
    id: 1,
    title: "Challenge",
    slug: "challenge",
    description: "Description",
    category: "Web",
    category_slug: "web",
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

const allChallenges = [
  challenge({
    id: 1,
    title: "Layered Welcome",
    slug: "layers-of-welcome",
    category: "Crypto",
    category_slug: "crypto",
    current_points: 100,
    solved: true,
    first_blood_at: "2026-12-27T10:05:00Z",
  }),
  challenge({
    id: 2,
    title: "Base64 Warm-up",
    slug: "base64-warm-up",
    category: "Crypto",
    category_slug: "crypto",
    current_points: 100,
    difficulty: "EASY",
  }),
  challenge({
    id: 3,
    title: "SQL Blind Riddle",
    slug: "sql-blind-riddle",
    category: "Web",
    category_slug: "web",
    current_points: 440,
    difficulty: "HARD",
  }),
];

function mockServersideChallengeList(items = allChallenges) {
  mocks.getChallenges.mockImplementation(async (params: Record<string, string | number> = {}) => {
    let rows = [...items];
    if (params.category) rows = rows.filter((item) => item.category_slug === params.category);
    if (params.difficulty) rows = rows.filter((item) => item.difficulty === params.difficulty);
    if (params.status === "SOLVED") rows = rows.filter((item) => item.solved);
    if (params.status === "UNSOLVED") rows = rows.filter((item) => !item.solved);
    if (params.search) {
      const term = String(params.search).toLowerCase();
      rows = rows.filter((item) => item.title.toLowerCase().includes(term) || item.category.toLowerCase().includes(term));
    }
    if (params.points === "0-150") rows = rows.filter((item) => (item.current_points ?? 0) <= 150);
    if (params.sort === "POINTS_DESC")
      rows.sort((a, b) => (b.current_points ?? 0) - (a.current_points ?? 0) || a.title.localeCompare(b.title));
    if (params.sort === "POINTS_ASC")
      rows.sort((a, b) => (a.current_points ?? 0) - (b.current_points ?? 0) || a.title.localeCompare(b.title));
    const pageSize = Number(params.page_size ?? 100);
    const page = Number(params.page ?? 1);
    const pages = Math.max(1, Math.ceil(rows.length / pageSize));
    const start = (page - 1) * pageSize;
    return {
      available: true,
      message: "Challenges are now available.",
      total: rows.length,
      count: rows.length,
      page,
      page_size: pageSize,
      pages,
      summary: {
        total: rows.length,
        solved: rows.filter((item) => item.solved).length,
        unsolved: rows.filter((item) => !item.solved).length,
      },
      challenges: rows.slice(start, start + pageSize),
    };
  });
}

function mockCategoryStats() {
  mocks.getChallengeCategories.mockResolvedValue({
    results: officialCategories.map(([slug, name], index) => ({
      order: index,
      slug,
      name,
      description: name === "Web" ? "Web application security and API flaws." : `${name} challenges.`,
      challenge_count: slug === "web" ? 1 : slug === "crypto" ? 2 : 0,
      solved_count: slug === "crypto" ? 1 : 0,
      completion_percent: slug === "crypto" ? 50 : 0,
      points_total: slug === "web" ? 440 : slug === "crypto" ? 200 : 0,
    })),
  });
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
      results: [{ id: 7, title: "Warmup", category: "Web", category_slug: "web", difficulty: "EASY" }],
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

  it("shows all eight categories and uses server-side combined filters with real category cards", async () => {
    mocks.getDashboard.mockResolvedValue({
      role: "CHALLENGER",
      event: { slug: "kiut-ctf", name: "KIUT CTF" },
      leaderboard: { results: [], count: 0, frozen: false },
    });
    mockCategoryStats();
    mockServersideChallengeList();

    render(
      <MemoryRouter>
        <ChallengesPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Layered Welcome")).toBeInTheDocument());
    expect(screen.getByText("1 of 3 solved · 3 challenges available")).toBeInTheDocument();
    const categoryGrid = screen.getByLabelText("Challenge categories");
    officialCategories.forEach(([, name]) => {
      expect(within(categoryGrid).getByRole("button", { name: new RegExp(name) })).toBeInTheDocument();
    });
    expect(within(categoryGrid).getByText("Web application security and API flaws.")).toBeInTheDocument();
    expect(within(categoryGrid).getByText("1/2 solved · 50%")).toBeInTheDocument();
    expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ page: 1, page_size: 12 }));

    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "Base64" } });
    await waitFor(() => expect(screen.getByText("Base64 Warm-up")).toBeInTheDocument());
    expect(screen.queryByText("Layered Welcome")).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ search: "Base64", page: 1 })));

    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "" } });
    fireEvent.click(within(categoryGrid).getByRole("button", { name: /Web/ }));
    await waitFor(() => expect(screen.getByText("SQL Blind Riddle")).toBeInTheDocument());
    expect(screen.queryByText("Base64 Warm-up")).not.toBeInTheDocument();
    expect(screen.getByText(/0 of 1 completed/)).toBeInTheDocument();
    expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ category: "web", page: 1 }));
    fireEvent.click(within(categoryGrid).getByRole("button", { name: /Web/ }));
    await waitFor(() => expect(screen.getByText("Base64 Warm-up")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "SOLVED" } });
    await waitFor(() => expect(screen.getByText("Layered Welcome")).toBeInTheDocument());
    expect(screen.queryByText("SQL Blind Riddle")).not.toBeInTheDocument();
    expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ status: "SOLVED" }));

    fireEvent.change(screen.getByLabelText("Status"), { target: { value: "ALL" } });
    fireEvent.change(screen.getByLabelText("Points"), { target: { value: "0-150" } });
    await waitFor(() => expect(screen.queryByText("SQL Blind Riddle")).not.toBeInTheDocument());
    expect(screen.getByText("Base64 Warm-up")).toBeInTheDocument();
    expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ points: "0-150" }));

    fireEvent.change(screen.getByLabelText("Points"), { target: { value: "ALL" } });
    fireEvent.change(screen.getByLabelText("Sort"), { target: { value: "POINTS_DESC" } });
    const list = screen.getByLabelText("Challenge list");
    await waitFor(() => {
      const titles = within(list)
        .getAllByRole("link")
        .map((link) => link.querySelector("strong")?.textContent);
      expect(titles).toEqual(["SQL Blind Riddle", "Base64 Warm-up", "Layered Welcome"]);
    });
    expect(screen.getByText("First Blood claimed")).toBeInTheDocument();
  });

  it("supports search combined with category filtering and pagination preserves filters", async () => {
    mocks.getDashboard.mockResolvedValue({
      role: "CHALLENGER",
      event: { slug: "kiut-ctf", name: "KIUT CTF" },
      leaderboard: { results: [], count: 0, frozen: false },
    });
    mockCategoryStats();
    const manyWeb = Array.from({ length: 13 }, (_, index) =>
      challenge({
        id: 100 + index,
        title: `Web Target ${index + 1}`,
        slug: `web-target-${index + 1}`,
        category: "Web",
        category_slug: "web",
        current_points: 100 + index,
      }),
    );
    mockServersideChallengeList(manyWeb);

    render(
      <MemoryRouter>
        <ChallengesPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Web Target 1")).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "web" } });
    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "Target" } });
    await waitFor(() =>
      expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ category: "web", search: "Target", page: 1 })),
    );

    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "" } });
    await waitFor(() => expect(screen.getByText("Next")).toBeInTheDocument());
    fireEvent.click(screen.getByText("Next"));
    await waitFor(() =>
      expect(mocks.getChallenges).toHaveBeenCalledWith(expect.objectContaining({ category: "web", page: 2, page_size: 12 })),
    );
    expect(await screen.findByText("Page 2 of 2")).toBeInTheDocument();
    expect(screen.getByText("Web Target 13")).toBeInTheDocument();
  });

  it("shows loading and empty filter states", async () => {
    mocks.getDashboard.mockResolvedValue({
      role: "CHALLENGER",
      event: { slug: "kiut-ctf", name: "KIUT CTF" },
      leaderboard: { results: [], count: 0, frozen: false },
    });
    mockCategoryStats();
    let resolveList: ((value: unknown) => void) | undefined;
    mocks.getChallenges.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveList = resolve;
        }),
    );

    render(
      <MemoryRouter>
        <ChallengesPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Loading challenges…")).toBeInTheDocument();
    await waitFor(() => expect(resolveList).toBeDefined());
    resolveList?.({
      available: true,
      message: "Challenges are now available.",
      total: 0,
      count: 0,
      page: 1,
      page_size: 12,
      pages: 1,
      summary: { total: 0, solved: 0, unsolved: 0 },
      challenges: [],
    });
    expect(await screen.findByText("No challenges are published yet.")).toBeInTheDocument();
  });
});
