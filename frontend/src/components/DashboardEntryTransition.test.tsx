import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  status: "authenticated" as "authenticated" | "anonymous" | "loading" | "error",
  session: {
    user: { id: 2, username: "amina", full_name: "Amina Hassan", email: "amina@example.ac.tz" },
    is_administrator: false,
    must_change_password: false,
  } as Record<string, unknown> | null,
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    status: auth.status,
    session: auth.session,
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

vi.mock("../pages/LoginPage", () => ({
  default: () => (
    <>
      <h1>Welcome back</h1>
      <p>Login form</p>
    </>
  ),
}));

vi.mock("../pages/DashboardPage", async () => {
  const { Link } = await import("react-router-dom");
  return {
    default: () => (
      <div>
        <h1>Dashboard ready</h1>
        <Link to="/notifications">Open notifications</Link>
      </div>
    ),
  };
});

vi.mock("../pages/NotificationsPage", () => ({
  default: () => <h1>Notifications ready</h1>,
}));

import App from "../App";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  window.sessionStorage.clear();
  auth.status = "authenticated";
  auth.session = {
    user: { id: 2, username: "amina", full_name: "Amina Hassan", email: "amina@example.ac.tz" },
    is_administrator: false,
    must_change_password: false,
  };
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null as never);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  document.documentElement.className = "";
});

describe("Dashboard entry transition", () => {
  it("runs once for 4.8 seconds, keeps the dashboard mounted and then makes it interactive", () => {
    renderAt("/");

    const heading = document.querySelector(".ctf-entry-surface h1") as HTMLElement;
    expect(heading).toHaveTextContent("Dashboard ready");
    const surface = document.querySelector(".ctf-entry-surface") as HTMLElement;
    expect(surface).toHaveClass("is-entering");
    expect(surface).toHaveAttribute("inert");
    expect(document.querySelector(".ctf-reveal")).toHaveAttribute("data-reveal", "full");
    expect(document.querySelector(".ctf-reveal")).toHaveAttribute("data-mode", "fallback");

    act(() => {
      vi.advanceTimersByTime(3200);
    });
    expect(document.querySelector(".ctf-reveal")).toBeInTheDocument();
    expect(surface).toHaveClass("is-entering");

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();
    expect(surface).not.toHaveClass("is-entering");
    expect(surface).not.toHaveAttribute("inert");
    expect(window.sessionStorage.getItem("kiut-ctf-logo-revealed")).toBe("1");
    expect(document.querySelector(".ctf-entry-surface h1")).toBe(heading);
  });

  it("does not replay on internal dashboard navigation or a returning page view", () => {
    const first = renderAt("/");
    act(() => {
      vi.advanceTimersByTime(4800);
    });
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Open notifications" }));
    expect(screen.getByRole("heading", { name: "Notifications ready" })).toBeInTheDocument();
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();

    first.unmount();
    renderAt("/notifications");
    expect(screen.getByRole("heading", { name: "Notifications ready" })).toBeInTheDocument();
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();
    expect(document.querySelector(".ctf-entry-surface")).not.toHaveClass("is-entering");
  });

  it("does not run on the sign-in page", () => {
    auth.status = "anonymous";
    auth.session = null;
    renderAt("/login");

    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeInTheDocument();
    expect(screen.getByText("Login form")).toBeInTheDocument();
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();
    expect(document.querySelector(".ctf-entry-surface")).not.toHaveClass("is-entering");
  });

  it("uses a short static fade for reduced motion", () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    renderAt("/");
    const overlay = document.querySelector(".ctf-reveal");
    expect(overlay).toHaveAttribute("data-reveal", "reduced");
    expect(overlay).toHaveAttribute("data-mode", "reduced");

    act(() => {
      vi.advanceTimersByTime(800);
    });
    expect(document.querySelector(".ctf-reveal")).not.toBeInTheDocument();
    expect(document.querySelector(".ctf-entry-surface")).not.toHaveClass("is-entering");
  });
});
