import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getAdminEvents: vi.fn(),
  getAdminChallenges: vi.fn(),
  getAdminChallengeCategories: vi.fn(),
  createChallenge: vi.fn(),
  updateChallenge: vi.fn(),
  lockChallenge: vi.fn(),
  setChallengeFlag: vi.fn(),
  uploadChallengeAttachment: vi.fn(),
  deleteChallengeAttachment: vi.fn(),
  createHint: vi.fn(),
  updateHint: vi.fn(),
  deleteHint: vi.fn(),
  getAdminChallengeActivity: vi.fn(),
}));

vi.mock("../../api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 500;
  },
  api: mocks,
}));

vi.mock("../../auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      user: { id: 1, username: "admin" },
      is_administrator: true,
      permissions: ["challenge.manage", "challenge.flag", "challenge.file", "hint.manage"],
    },
  }),
}));

import AdminChallengesPage from "./AdminChallengesPage";

const official = [
  ["crypto", "Crypto"],
  ["web", "Web"],
  ["pwn", "Pwn"],
  ["forensic", "Forensic"],
  ["osint", "OSINT"],
  ["reversing", "Reversing"],
  ["quantum", "Quantum"],
  ["blockchain", "Blockchain"],
] as const;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AdminChallengesPage", () => {
  it("uses only the eight official categories and sends slug values to the backend", async () => {
    mocks.getAdminEvents.mockResolvedValue({
      results: [
        {
          id: 1,
          name: "KIUT Cyber Competition",
          slug: "kiut-cyber-competition",
          description: "",
          rules_text: "",
          state: "ACTIVE",
          timezone: "Africa/Dar_es_Salaam",
          registration_opens_at: null,
          registration_closes_at: null,
          starts_at: null,
          ends_at: null,
          registration_open: false,
          registration_message: "",
          scoreboard_freeze_enabled: false,
        },
      ],
    });
    mocks.getAdminChallengeCategories.mockResolvedValue({
      results: official.map(([slug, name], index) => ({
        slug,
        name,
        description: `${name} category`,
        order: index,
      })),
    });
    const webChallenge = {
      id: 5,
      title: "Open Bucket Brief",
      category: "Web",
      category_slug: "web",
      difficulty: "MEDIUM",
      state: "DRAFT",
      description: "Find the exposed bucket.",
      points_mode: "FIXED",
      fixed_points: 330,
      current_points: 330,
      solve_count: 0,
      attempt_count: 0,
      flag_configured: false,
      hints: [],
      attachments: [],
    };
    const legacyChallenge = {
      ...webChallenge,
      id: 6,
      title: "Legacy Challenge",
      category: "Miscellaneous",
      category_slug: undefined,
    };
    mocks.getAdminChallenges.mockImplementation(async (_eventId?: number, params: Record<string, string> = {}) => {
      if (params.category === "web") return { results: [webChallenge] };
      return { results: [webChallenge, legacyChallenge] };
    });
    mocks.createChallenge.mockResolvedValue(webChallenge);

    render(
      <MemoryRouter initialEntries={["/admin/challenges"]}>
        <AdminChallengesPage />
      </MemoryRouter>,
    );

    await waitFor(() => expect(mocks.getAdminChallenges).toHaveBeenCalledWith(1, expect.anything()));
    expect(await screen.findByText("Open Bucket Brief")).toBeInTheDocument();
    expect(screen.getByText(/Legacy category/)).toBeInTheDocument();

    const createCategory = document.getElementById("ch-cat") as HTMLSelectElement;
    expect(within(createCategory).getAllByRole("option")).toHaveLength(8);
    expect(Array.from(createCategory.options).map((option) => option.value)).toEqual(
      official.map(([slug]) => slug),
    );
    expect(Array.from(createCategory.options).map((option) => option.textContent)).toEqual(
      official.map(([, name]) => name),
    );

    fireEvent.change(screen.getByLabelText("Filter by category"), { target: { value: "web" } });
    await waitFor(() =>
      expect(mocks.getAdminChallenges).toHaveBeenCalledWith(1, expect.objectContaining({ category: "web" })),
    );
    expect(screen.queryByText("Legacy Challenge")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search challenges"), { target: { value: "Open" } });
    await waitFor(() =>
      expect(mocks.getAdminChallenges).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ category: "web", search: "Open" }),
      ),
    );

    fireEvent.change(document.getElementById("ch-title") as HTMLInputElement, { target: { value: "New Crypto Challenge" } });
    fireEvent.change(document.getElementById("ch-cat") as HTMLSelectElement, { target: { value: "crypto" } });
    fireEvent.change(document.getElementById("ch-desc") as HTMLTextAreaElement, { target: { value: "Cipher challenge description" } });
    fireEvent.click(screen.getByRole("button", { name: "Create challenge" }));

    await waitFor(() =>
      expect(mocks.createChallenge).toHaveBeenCalledWith(
        expect.objectContaining({ event_id: 1, title: "New Crypto Challenge", category: "crypto" }),
      ),
    );
  });

  it("shows grouped categories, filters, and participant preview", async () => {
    mocks.getAdminEvents.mockResolvedValue({ results: [{ id: 1, name: "Event" }] });
    mocks.getAdminChallengeCategories.mockResolvedValue({
      results: official.map(([slug, name], index) => ({
        slug,
        name,
        description: "",
        order: index,
      })),
    });
    mocks.getAdminChallenges.mockImplementation(async (_eventId?: number, params: Record<string, string> = {}) => {
      const rows = [
        {
          id: 5,
          title: "Web Challenge",
          category: "Web",
          category_slug: "web",
          difficulty: "EASY",
          state: "DRAFT",
          description: "Web description",
          points_mode: "FIXED",
          fixed_points: 100,
          current_points: 100,
          solve_count: 0,
          attempt_count: 0,
          flag_configured: false,
          hints: [],
          attachments: [],
        },
        {
          id: 6,
          title: "Crypto Challenge",
          category: "Crypto",
          category_slug: "crypto",
          difficulty: "EASY",
          state: "DRAFT",
          description: "Crypto description",
          points_mode: "FIXED",
          fixed_points: 100,
          current_points: 100,
          solve_count: 0,
          attempt_count: 0,
          flag_configured: false,
          hints: [],
          attachments: [],
        },
      ];
      return { results: params.category === "web" ? rows.filter((item) => item.category_slug === "web") : rows };
    });

    render(
      <MemoryRouter initialEntries={["/admin/challenges?category=web"]}>
        <AdminChallengesPage />
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(mocks.getAdminChallenges).toHaveBeenCalledWith(1, expect.objectContaining({ category: "web" })),
    );
    expect(await screen.findByText("Web Challenge")).toBeInTheDocument();
    const previewButtons = screen.getAllByRole("button", { name: "Preview" });
    fireEvent.click(previewButtons[0]);
    expect(screen.getByText(/Participant preview: Web Challenge/)).toBeInTheDocument();
    expect(screen.getByText("Flag: hidden from participants · Hints: 0 · Attachments: 0")).toBeInTheDocument();
  });
});
