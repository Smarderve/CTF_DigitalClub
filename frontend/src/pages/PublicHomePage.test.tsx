import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import PublicHomePage from "./PublicHomePage";

vi.mock("../api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 0;
    code = "ERROR";
    details = {};
  },
  api: {
    getEvents: vi.fn(),
    getUniversities: vi.fn(),
  },
  fieldErrors: () => ({}),
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    status: "anonymous",
    session: null,
    bootError: null,
    mfaChallenge: null,
    retryBoot: vi.fn(),
    login: vi.fn(),
    completeMfa: vi.fn(),
    logout: vi.fn(async () => {}),
    clearMfaChallenge: vi.fn(),
  }),
}));

const event = {
  id: 1,
  slug: "kiut-cyber-competition",
  name: "KIUT Cyber Competition",
  state: "REGISTRATION_OPEN",
  timezone: "Africa/Dar_es_Salaam",
  registration_opens_at: "2026-12-18T08:00:00Z",
  registration_closes_at: null,
  starts_at: "2027-02-20T05:00:00Z",
  ends_at: "2027-02-20T17:00:00Z",
  registration_open: true,
  registration_message: "",
  description: "An individual cybersecurity competition.",
};

const university = {
  id: 1,
  name: "Kampala International University in Tanzania",
  short_name: "KIUT",
  university_type: "KIUT",
  is_active: true,
};

function renderPage() {
  return render(
    <MemoryRouter>
      <PublicHomePage />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("PublicHomePage", () => {
  it("shows the published event and links visitors to Join Competition", async () => {
    vi.mocked(api.getEvents).mockResolvedValueOnce({ results: [event] } as never);
    vi.mocked(api.getUniversities).mockResolvedValueOnce({ results: [university] } as never);

    renderPage();

    expect(await screen.findByRole("heading", { name: "KIUT Cyber Competition" })).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Join Competition/ })[0]).toHaveAttribute(
      "href",
      "/events/kiut-cyber-competition",
    );
    expect(screen.getAllByText("Kampala International University in Tanzania")[0]).toBeInTheDocument();
  });

  it("shows the backend error with a working retry action when the event is unavailable", async () => {
    vi.mocked(api.getEvents)
      .mockRejectedValueOnce(new Error("Service unavailable"))
      .mockResolvedValueOnce({ results: [event] } as never);
    vi.mocked(api.getUniversities)
      .mockResolvedValueOnce({ results: [university] } as never)
      .mockResolvedValueOnce({ results: [university] } as never);

    renderPage();

    expect(await screen.findByText("Competition details could not be loaded")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
    expect(await screen.findByRole("heading", { name: "KIUT Cyber Competition" })).toBeInTheDocument();
    expect(api.getEvents).toHaveBeenCalledTimes(2);
  });
});
