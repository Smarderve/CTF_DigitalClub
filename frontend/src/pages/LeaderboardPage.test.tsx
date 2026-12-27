import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getLeaderboard: vi.fn() }));
const authState = vi.hoisted(() => ({ session: null as null | Record<string, unknown> }));

vi.mock("../api/client", () => ({
  api: { getLeaderboard: mocks.getLeaderboard },
  fieldErrors: () => ({}),
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ session: authState.session }),
}));

vi.mock("../components/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import LeaderboardPage from "./LeaderboardPage";

const participantSession = {
  user: {
    id: 2,
    username: "amina",
    email: "amina@example.ac.tz",
    full_name: "Amina Hassan",
    display_name: "amina",
    account_category: "COMPETITOR",
  },
  is_administrator: false,
  permissions: [],
  university: null,
};

function leaderboard(overrides: Record<string, unknown> = {}) {
  return {
    event: {
      id: 1,
      name: "KIUT Cyber Competition",
      slug: "kiut-cyber-competition",
      description: "",
      state: "ACTIVE",
      timezone: "Africa/Dar_es_Salaam",
      starts_at: "2027-02-20T05:00:00Z",
      ends_at: "2027-02-20T17:00:00Z",
    },
    competition_status: "ACTIVE",
    competition_active: true,
    frozen: false,
    leaderboard: { results: [], count: 0 },
    my_standing: null,
    hidden_from_standings: false,
    stats: { approved_participants: 0, listed_participants: 0 },
    ranking_rule: "Ranked by points, then solves, then earliest time.",
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  authState.session = participantSession;
});

describe("LeaderboardPage table", () => {
  it("keeps the real table and headers visible before the competition starts", async () => {
    authState.session = participantSession;
    mocks.getLeaderboard.mockResolvedValue(
      leaderboard({
        competition_status: "UPCOMING",
        competition_active: false,
        event: {
          id: 1,
          name: "KIUT Cyber Competition",
          slug: "kiut-cyber-competition",
          state: "REGISTRATION_OPEN",
          timezone: "Africa/Dar_es_Salaam",
          starts_at: "2027-02-20T05:00:00Z",
          ends_at: "2027-02-20T17:00:00Z",
        },
      }),
    );

    render(
      <MemoryRouter>
        <LeaderboardPage />
      </MemoryRouter>,
    );

    const table = await screen.findByRole("table", { name: "Competition standings" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent?.trim()),
    ).toEqual([
      "Position",
      "Photo",
      "Username",
      "Full name",
      "University / institution",
      "Points",
      "Challenges solved",
      "First Bloods",
    ]);
    expect(within(table).getByRole("cell", { name: "No standings to show yet." })).toHaveAttribute(
      "colspan",
      "8",
    );
    expect(screen.queryByText(/competition has not started yet/i)).not.toBeInTheDocument();
  });

  it("renders real backend results with linked avatars and usernames", async () => {
    authState.session = participantSession;
    const rows = [
      {
        rank: 1,
        username: "amina",
        full_name: "Amina Hassan",
        avatar_url: "/api/v1/auth/avatar/2/?v=abc",
        university: { name: "University of Dar es Salaam", short_name: "UDSM" },
        points: 150,
        solves: 2,
        first_bloods: 1,
      },
      {
        rank: 2,
        username: "baraka",
        full_name: "Baraka Juma",
        avatar_url: null,
        university: { name: "Kampala International University in Tanzania", short_name: "KIUT" },
        points: 50,
        solves: 1,
      },
    ];
    mocks.getLeaderboard.mockResolvedValue(
      leaderboard({
        leaderboard: { results: rows, count: 2 },
        my_standing: rows[0],
        stats: { approved_participants: 2, listed_participants: 2 },
      }),
    );

    render(
      <MemoryRouter>
        <LeaderboardPage />
      </MemoryRouter>,
    );

    const table = await screen.findByRole("table", { name: "Competition standings" });
    expect(within(table).getByRole("link", { name: "@amina" })).toHaveAttribute(
      "href",
      "/participants/amina",
    );
    expect(within(table).getByRole("link", { name: "View amina's profile" })).toHaveAttribute(
      "href",
      "/participants/amina",
    );
    expect(within(table).getByRole("link", { name: "View baraka's profile" })).toHaveAttribute(
      "href",
      "/participants/baraka",
    );
    expect(within(table).getByText("UDSM")).toBeInTheDocument();
    expect(within(table).getByText("Amina Hassan")).toBeInTheDocument();
    expect(within(table).getByText("Baraka Juma")).toBeInTheDocument();
    expect(within(table).getByText("150 pts")).toBeInTheDocument();
    expect(within(table).getByText("First Blood × 1")).toBeInTheDocument();
    expect(screen.getByText(/2 listed participants/)).toBeInTheDocument();
    const aminaRow = within(table).getByRole("link", { name: "@amina" }).closest("tr");
    expect(aminaRow).toHaveClass("is-me");
  });

  it("keeps the table visible while the scoreboard is frozen and empty", async () => {
    authState.session = participantSession;
    mocks.getLeaderboard.mockResolvedValue(
      leaderboard({
        frozen: true,
        competition_status: "ACTIVE",
        leaderboard: { results: [], count: 0 },
        my_standing: null,
      }),
    );

    render(
      <MemoryRouter>
        <LeaderboardPage />
      </MemoryRouter>,
    );

    const table = await screen.findByRole("table", { name: "Competition standings" });
    expect(within(table).getByRole("columnheader", { name: "University / institution" })).toBeInTheDocument();
    expect(
      within(table).getByRole("cell", { name: "Standings are not published yet." }),
    ).toBeInTheDocument();
    expect(screen.getByText(/scoreboard is frozen/i)).toBeInTheDocument();
  });
});
