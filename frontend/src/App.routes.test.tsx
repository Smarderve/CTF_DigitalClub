import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./api/client", () => {
  const call = vi.fn(async () => ({ results: [] }));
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

vi.mock("./auth/AuthContext", () => ({
  useAuth: () => ({
    status: "anonymous",
    session: null,
    bootError: null,
    mfaChallenge: null,
    retryBoot: vi.fn(),
    login: vi.fn(),
    completeMfa: vi.fn(),
    signInWithSession: vi.fn(),
    logout: vi.fn(async () => {}),
    clearMfaChallenge: vi.fn(),
  }),
}));

import App from "./App";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Application routes", () => {
  it("sends anonymous visitors at / to the sign-in page", async () => {
    renderAt("/");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("renders the registration page at /register without event loading", async () => {
    renderAt("/register");
    expect(await screen.findByRole("heading", { name: "Create account" })).toBeInTheDocument();
    expect(screen.queryByText(/Loading event/i)).not.toBeInTheDocument();
  });

  it("renders the sign-in page at /login", async () => {
    renderAt("/login");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("does not render a public events directory at /events", async () => {
    renderAt("/events");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });

  it("protects /admin and sends anonymous visitors to sign in", async () => {
    renderAt("/admin");
    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
  });

  it("renders the not-found page for unknown routes", async () => {
    renderAt("/does-not-exist");
    expect(await screen.findByRole("heading", { name: "Page not found" })).toBeInTheDocument();
  });
});
