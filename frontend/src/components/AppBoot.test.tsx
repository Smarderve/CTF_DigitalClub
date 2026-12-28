import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authState = vi.hoisted(() => ({
  status: "loading" as "loading" | "authenticated" | "anonymous" | "error",
  session: null,
  bootError: null as string | null,
  mfaChallenge: null,
  retryBoot: vi.fn(async () => {}),
  refreshSession: vi.fn(async () => {}),
  login: vi.fn(async () => ({ mfaRequired: false })),
  completeMfa: vi.fn(),
  signInWithSession: vi.fn(),
  logout: vi.fn(async () => {}),
  clearMfaChallenge: vi.fn(),
}));

vi.mock("../api/client", () => {
  const call = vi.fn(() => new Promise(() => {}));
  return {
    ApiError: class ApiError extends Error {
      status = 0;
      code = "ERROR";
      details = {};
    },
    api: new Proxy({}, { get: () => call }),
    fieldErrors: () => ({}),
  };
});

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => authState,
}));

import App from "../App";
import { BOOT_EXIT_MS } from "./LoadingScreen";

function ui() {
  return (
    <MemoryRouter initialEntries={["/login"]}>
      <App />
    </MemoryRouter>
  );
}

function mockMatchMedia(reduced: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: reduced && query === "(prefers-reduced-motion: reduce)",
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

beforeEach(() => {
  authState.status = "loading";
  authState.bootError = null;
  authState.retryBoot.mockClear();
  window.sessionStorage.clear();
  mockMatchMedia(false);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
});

describe("Application boot loading overlay", () => {
  it("shows the branded loader while the session is checked and reveals login smoothly", () => {
    const { container, rerender } = render(ui());

    expect(container.querySelector(".ctf-boot")).toBeInTheDocument();
    expect(document.querySelector(".ctf-auth-page")).not.toBeInTheDocument();

    authState.status = "anonymous";
    rerender(ui());

    expect(container.querySelector(".ctf-boot")).toHaveClass("is-leaving");
    expect(document.querySelector(".ctf-auth-page")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BOOT_EXIT_MS);
    });
    expect(container.querySelector(".ctf-boot")).not.toBeInTheDocument();
    expect(document.querySelector(".ctf-auth-page")).toBeInTheDocument();
  });

  it("reveals the session error screen with a working retry action after a failed check", () => {
    const { container, rerender } = render(ui());

    authState.status = "error";
    authState.bootError = "Unable to connect. Please try again.";
    rerender(ui());

    expect(container.querySelector(".ctf-boot")).toHaveClass("is-leaving");
    expect(screen.getByText("We could not check your session")).toBeInTheDocument();
    expect(screen.getByText("Unable to connect. Please try again.")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BOOT_EXIT_MS);
    });
    expect(container.querySelector(".ctf-boot")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(authState.retryBoot).toHaveBeenCalledTimes(1);
  });
});
