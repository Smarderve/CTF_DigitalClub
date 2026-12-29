import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getChallenge: vi.fn(),
  getChallengeResults: vi.fn(),
  getChallengeTimer: vi.fn(),
  startChallenge: vi.fn(),
  challengeTimerAction: vi.fn(),
  submitFlag: vi.fn(),
  unlockHint: vi.fn(),
  downloadAttachment: vi.fn(),
}));

vi.mock("../api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 500;
  },
  api: mocks,
}));

vi.mock("../components/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import ChallengeDetailPage from "./ChallengeDetailPage";

const now = "2026-12-27T10:00:00Z";

function notStartedTimer(overrides: Record<string, unknown> = {}) {
  return {
    challenge_id: 7,
    status: "NOT_STARTED",
    running: false,
    started_at: null,
    completed_at: null,
    accumulated_ms: 0,
    elapsed_ms: 0,
    server_time: now,
    ...overrides,
  };
}

function challenge(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    title: "Layered Welcome",
    slug: "layers-of-welcome",
    description: "Description\nDecode the layers.\nInstructions\nSubmit the flag.",
    category: "Miscellaneous",
    difficulty: "EASY",
    points_mode: "FIXED",
    current_points: 100,
    first_blood_bonus_points: 25,
    solve_count: 1,
    attempt_count: 2,
    solved: false,
    first_blood_at: "2026-12-27T10:05:00Z",
    first_blood_username: "alpha",
    attachments: [{ id: 1, filename: "layers.txt", size: 120, content_type: "text/plain" }],
    hints: [{ id: 3, order: 1, title: "Free hint", released: true, unlocked: true, body: "Think in layers." }],
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderDetail() {
  render(
    <MemoryRouter initialEntries={["/challenges/7"]}>
      <Routes>
        <Route path="/challenges/:id" element={<ChallengeDetailPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("ChallengeDetailPage", () => {
  it("shows first blood, solve history with durations and controls the server timer", async () => {
    mocks.getChallenge.mockResolvedValue(challenge());
    mocks.getChallengeResults.mockResolvedValue({
      challenge: { id: 7, title: "Layered Welcome", category: "Miscellaneous", difficulty: "EASY" },
      frozen: false,
      count: 2,
      message: "",
      results: [
        {
          rank: 1,
          username: "alpha",
          university: { name: "Kampala International University in Tanzania", short_name: "KIUT" },
          points: 100,
          solved_at: "2026-12-27T10:05:00Z",
          started_at: "2026-12-27T09:56:18Z",
          time_spent_seconds: 522,
          first_blood: true,
        },
        {
          rank: 2,
          username: "beta",
          university: { name: "University of Dar es Salaam", short_name: "UDSM" },
          points: 100,
          solved_at: "2026-12-27T10:20:00Z",
          started_at: "2026-12-27T10:05:40Z",
          time_spent_seconds: 860,
          first_blood: false,
        },
      ],
    });
    mocks.getChallengeTimer.mockResolvedValue(notStartedTimer());
    mocks.startChallenge.mockResolvedValue(
      notStartedTimer({
        status: "RUNNING",
        running: true,
        started_at: now,
        elapsed_ms: 1000,
      }),
    );

    renderDetail();

    await waitFor(() => expect(screen.getByRole("heading", { name: "Layered Welcome" })).toBeInTheDocument());
    expect(screen.getByText("+25 pts")).toBeInTheDocument();
    expect(screen.getByText("@alpha ·", { exact: false })).toBeInTheDocument();
    expect(await screen.findByText("Solved in 08m 42s", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("@beta", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("14m 20s")).toBeInTheDocument();
    expect(screen.getByText("UDSM", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("2 successful solvers")).toBeInTheDocument();
    expect(screen.getByText("Think in layers.")).toBeInTheDocument();

    const start = await screen.findByRole("button", { name: "Start timer" });
    fireEvent.click(start);
    await waitFor(() => expect(mocks.startChallenge).toHaveBeenCalledWith(7));
    expect(await screen.findByRole("button", { name: "Pause" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resume" })).not.toBeInTheDocument();
  });

  it("submits a flag and displays correct-flag feedback with first blood bonus", async () => {
    mocks.getChallenge.mockResolvedValue(challenge({ first_blood_at: null, first_blood_username: null, solve_count: 0 }));
    mocks.getChallengeResults.mockResolvedValue({
      challenge: { id: 7, title: "Layered Welcome", category: "Miscellaneous", difficulty: "EASY" },
      frozen: false,
      count: 0,
      message: "",
      results: [],
    });
    mocks.getChallengeTimer.mockResolvedValue(notStartedTimer());
    mocks.submitFlag.mockResolvedValue({
      correct: true,
      duplicate: false,
      first_blood: true,
      first_blood_bonus: 25,
      points_awarded: 125,
      total_score: 125,
      message: "Flag accepted.",
    });
    mocks.getChallenge
      .mockResolvedValueOnce(challenge({ first_blood_at: null, first_blood_username: null, solve_count: 0 }))
      .mockResolvedValue(
        challenge({
          solved: true,
          solve_count: 1,
          first_blood_at: "2026-12-27T10:00:00Z",
          first_blood_username: "spectator",
        }),
      );

    renderDetail();

    const input = await screen.findByLabelText("Flag");
    fireEvent.change(input, { target: { value: "FLAG{TEST_VALUE}" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit flag" }));

    await waitFor(() => expect(mocks.submitFlag).toHaveBeenCalledWith(7, "FLAG{TEST_VALUE}"));
    expect(await screen.findByText("Correct flag! Challenge conquered.")).toBeInTheDocument();
    expect(screen.getByText("+125 points.", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("First Blood! +25 bonus.", { exact: false })).toBeInTheDocument();
    expect(screen.getByTestId("flag-success-icon")).toBeInTheDocument();
    const firstBloodDialog = await screen.findByRole("dialog", { name: "FIRST BLOOD" });
    expect(firstBloodDialog).toHaveTextContent("YOU GOT THERE FIRST!");
    expect(firstBloodDialog).toHaveTextContent("Layered Welcome");
    await waitFor(() => expect(mocks.getChallenge).toHaveBeenCalledTimes(2));
    expect(screen.getByLabelText("Flag")).toBeDisabled();
  });
});
