import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => {
  class ApiError extends Error {
    status = 0;
    code = "ERROR";
    details = {};
  }
  return {
    ApiError,
    getSession: vi.fn(),
    login: vi.fn(),
    logout: vi.fn(async () => {}),
  };
});

vi.mock("../api/client", () => ({
  ApiError: apiMock.ApiError,
  fieldErrors: () => ({}),
  api: apiMock,
}));

vi.mock("../pages/DashboardPage", () => ({
  default: () => <h1>Dashboard ready</h1>,
}));

import App from "../App";
import { AuthProvider } from "../auth/AuthContext";

const session = {
  user: {
    id: 2,
    username: "amina",
    full_name: "Amina Hassan",
    email: "amina@example.ac.tz",
  },
  is_administrator: false,
  must_change_password: false,
};

beforeEach(() => {
  window.sessionStorage.clear();
  window.localStorage.clear();
  apiMock.getSession.mockReset();
  apiMock.login.mockReset();
  apiMock.logout.mockReset();
  const anonymousError = new apiMock.ApiError("Not signed in");
  anonymousError.status = 401;
  apiMock.getSession.mockRejectedValue(anonymousError);
  apiMock.login.mockResolvedValue({ mfa_required: false, session });
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null as never);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
});

describe("Successful login entrance transition", () => {
  it("plays the liquid logo reveal and bottom-to-top dashboard entrance even after a previous reveal", async () => {
    // Stale marker from an earlier dashboard visit in the same tab.
    window.sessionStorage.setItem("kiut-ctf-logo-revealed", "1");

    render(
      <MemoryRouter initialEntries={["/login"]}>
        <AuthProvider>
          <App />
        </AuthProvider>
      </MemoryRouter>,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByRole("heading", { name: "Welcome back" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email or username"), { target: { value: "amina" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "Amina-Pass-2026!" } });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Login" }));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText("Dashboard ready")).toBeTruthy();
    const surface = document.querySelector(".ctf-entry-surface") as HTMLElement;
    expect(surface).toHaveClass("is-entering");
    expect(surface).toHaveAttribute("inert");
    expect(document.querySelector(".ctf-reveal")).toBeInTheDocument();
    expect(apiMock.login).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(4800);
    });

    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();
    expect(surface).not.toHaveClass("is-entering");
    expect(surface).not.toHaveAttribute("inert");
    expect(window.sessionStorage.getItem("kiut-ctf-logo-revealed")).toBe("1");
  });
});
