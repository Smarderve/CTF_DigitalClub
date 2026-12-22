import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getDashboard: vi.fn(),
  getEventChallengeMetadata: vi.fn(),
  getChallenges: vi.fn(),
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
});
