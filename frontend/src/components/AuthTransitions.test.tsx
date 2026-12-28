import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  useAuth: () => ({
    status: "anonymous",
    session: null,
    bootError: null,
    mfaChallenge: null,
    retryBoot: vi.fn(async () => {}),
    refreshSession: vi.fn(async () => {}),
    login: vi.fn(async () => ({ mfaRequired: false })),
    completeMfa: vi.fn(),
    signInWithSession: vi.fn(),
    logout: vi.fn(async () => {}),
    clearMfaChallenge: vi.fn(),
  }),
}));

import App from "../App";
import { DIGITAL_CLUB_LOGO_TRANSPARENT } from "../brand";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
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
  window.sessionStorage.clear();
  mockMatchMedia(false);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.sessionStorage.clear();
});

describe("Authentication intro and route exchange", () => {
  it("plays the branded SVG intro once on the first login visit", () => {
    renderAt("/login");

    expect(document.querySelector(".ctf-auth-intro")).toBeInTheDocument();
    expect(document.querySelector(".ctf-auth-intro-logo img")).toHaveAttribute(
      "src",
      DIGITAL_CLUB_LOGO_TRANSPARENT,
    );
    expect(document.querySelectorAll(".ctf-auth-intro-line")).toHaveLength(11);
    expect(document.querySelectorAll(".ctf-auth-intro-shape")).toHaveLength(4);
    expect(window.sessionStorage.getItem("kiut-ctf-auth-intro-seen")).toBe("1");

    act(() => {
      vi.advanceTimersByTime(3750);
    });
    expect(document.querySelector(".ctf-auth-intro")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("opens /register directly without the intro and keeps separate page content", () => {
    renderAt("/register");

    expect(document.querySelector(".ctf-auth-intro")).not.toBeInTheDocument();
    expect(document.querySelector(".ctf-auth-page")).toHaveAttribute("data-mode", "register");
    expect(screen.getByRole("heading", { name: "Create account" })).toBeInTheDocument();
    expect(screen.getByLabelText("First name")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email or username")).not.toBeInTheDocument();
    expect(window.sessionStorage.getItem("kiut-ctf-auth-intro-seen")).toBe("1");
  });

  it("moves the branding panel and keeps both route forms during login to register", () => {
    renderAt("/login");
    act(() => {
      vi.advanceTimersByTime(3750);
    });

    fireEvent.click(screen.getByRole("link", { name: "Register" }));

    const page = document.querySelector(".ctf-auth-page") as HTMLElement;
    expect(page).toHaveAttribute("data-mode", "register");
    expect(page).toHaveAttribute("data-transition", "login-to-register");
    expect(page).toHaveClass("is-morphing");
    expect(document.querySelectorAll(".ctf-auth-content-layer")).toHaveLength(2);
    expect(document.querySelector(".ctf-auth-content-layer.is-leaving h1")).toHaveTextContent("Welcome back");
    expect(document.querySelector(".ctf-auth-content-layer.is-entering h1")).toHaveTextContent("Create account");
    expect(document.querySelectorAll(".ctf-auth-brand")).toHaveLength(1);
    expect(document.querySelectorAll(".ctf-auth-panel")).toHaveLength(1);

    act(() => {
      vi.advanceTimersByTime(760);
    });
    expect(page).not.toHaveClass("is-morphing");
    expect(page).not.toHaveAttribute("data-transition");
    expect(document.querySelectorAll(".ctf-auth-content-layer")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Create account" })).toBeInTheDocument();
    expect(screen.getByLabelText("First name")).toBeInTheDocument();
  });

  it("reverses the exchange and keeps outgoing registration values visible while moving", () => {
    renderAt("/register");
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Amina" } });
    fireEvent.click(screen.getByRole("link", { name: "Login" }));

    const page = document.querySelector(".ctf-auth-page") as HTMLElement;
    expect(page).toHaveAttribute("data-mode", "login");
    expect(page).toHaveAttribute("data-transition", "register-to-login");
    expect(page).toHaveClass("is-morphing");
    expect(document.querySelector(".ctf-auth-content-layer.is-leaving h1")).toHaveTextContent("Create account");
    expect(
      (document.querySelector(".ctf-auth-content-layer.is-leaving #first_name") as HTMLInputElement).value,
    ).toBe("Amina");
    expect(document.querySelector(".ctf-auth-content-layer.is-entering h1")).toHaveTextContent("Welcome back");

    act(() => {
      vi.advanceTimersByTime(760);
    });
    expect(page).not.toHaveClass("is-morphing");
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email or username")).toBeInTheDocument();
  });

  it("skips the intro and section movement when reduced motion is requested", () => {
    mockMatchMedia(true);
    renderAt("/login");

    expect(document.querySelector(".ctf-auth-intro")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: "Register" }));
    const page = document.querySelector(".ctf-auth-page") as HTMLElement;
    expect(page).toHaveAttribute("data-mode", "register");
    expect(page).not.toHaveClass("is-morphing");
    expect(document.querySelectorAll(".ctf-auth-content-layer")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Create account" })).toBeInTheDocument();
  });

  it("reveals the login section directionally after logout without the intro", () => {
    window.sessionStorage.setItem("kiut-ctf-logout-return", "1");
    renderAt("/login");

    const page = document.querySelector(".ctf-auth-page") as HTMLElement;
    expect(page).toHaveClass("is-returning");
    expect(document.querySelector(".ctf-auth-intro")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(window.sessionStorage.getItem("kiut-ctf-logout-return")).toBeNull();

    act(() => {
      vi.advanceTimersByTime(900);
    });
    expect(page).not.toHaveClass("is-returning");
  });
});
