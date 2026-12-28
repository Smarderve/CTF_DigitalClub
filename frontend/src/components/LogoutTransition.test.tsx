import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiLogout: vi.fn(async () => undefined),
  logout: vi.fn(async () => undefined),
}));

vi.mock("../api/client", () => ({
  ApiError: class ApiError extends Error {
    status = 0;
    code = "ERROR";
    details = {};
  },
  api: new Proxy({}, { get: () => mocks.apiLogout }),
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      user: {
        id: 2,
        username: "amina",
        email: "amina@example.ac.tz",
        full_name: "Amina Hassan",
        display_name: "amina",
        account_category: "COMPETITOR",
        account_status: "ACTIVE",
        public_listing_opt_out: false,
        avatar_url: null,
      },
      is_administrator: false,
      permissions: [],
      university: null,
      roles: [],
    },
    logout: mocks.logout,
  }),
}));

import AppShell from "./AppShell";
import { LOGOUT_RETURN_STORAGE_KEY } from "./transitionTiming";

beforeEach(() => {
  window.sessionStorage.clear();
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null as never);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

function renderShell() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route
          path="/"
          element={
            <AppShell>
              <h1>Dashboard</h1>
            </AppShell>
          }
        />
        <Route path="/login" element={<h1>Login screen</h1>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("Logout transition sequence", () => {
  it("slides the dashboard up, runs the liquid logo reveal, then opens login", async () => {
    renderShell();

    fireEvent.click(screen.getByRole("button", { name: "Profile menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Log out" }));

    const shell = document.querySelector(".ctf-app") as HTMLElement;
    expect(shell).toHaveClass("is-logging-out");
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();

    // Stage 1: the dashboard stays mounted while it slides up.
    act(() => {
      vi.advanceTimersByTime(719);
    });
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();

    // Stage 2: after the slide-up, the liquid and logo overlay starts.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    const reveal = document.querySelector(".ctf-reveal") as HTMLElement;
    expect(reveal).toBeInTheDocument();
    expect(reveal).toHaveClass("is-logout");
    expect(reveal).toHaveAttribute("data-variant", "logout");
    expect(mocks.apiLogout).toHaveBeenCalled();

    // Stage 3: the logo/ liquid scene runs before login opens.
    act(() => {
      vi.advanceTimersByTime(3299);
    });
    expect(screen.queryByRole("heading", { name: "Login screen" })).not.toBeInTheDocument();

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByRole("heading", { name: "Login screen" })).toBeInTheDocument();
    expect(window.sessionStorage.getItem(LOGOUT_RETURN_STORAGE_KEY)).toBe("1");
    expect(mocks.logout).toHaveBeenCalled();
  });
});
