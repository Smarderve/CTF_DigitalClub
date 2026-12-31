import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: {
      getSession: mocks.getSession,
      logout: mocks.logout,
    },
  };
});

import { ApiError } from "../api/client";
import { AuthProvider, SESSION_NOTICE_KEY, useAuth } from "./AuthContext";

function Probe() {
  const { status, session, logout } = useAuth();
  useEffect(() => {
    (window as unknown as { __probe?: unknown }).__probe = { status, session, logout };
  }, [status, session, logout]);
  return <div data-testid="status">{status}:{session?.user.username ?? "none"}</div>;
}

const sessionPayload = {
  user: {
    id: 1,
    username: "amina",
    email: "amina@example.ac.tz",
    full_name: "Amina",
    display_name: "Amina",
    account_category: "COMPETITOR",
    account_status: "ACTIVE",
    public_listing_opt_out: false,
    email_verified: true,
  },
  university: null,
  registration_number: "",
  is_administrator: false,
  permissions: [],
  mfa_enabled: false,
  mfa_verified: false,
  roles: [],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

describe("AuthProvider session lifecycle", () => {
  it("clears the session and records a notice on a session-expired event", async () => {
    mocks.getSession.mockResolvedValue(sessionPayload);
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(await screen.findByText("authenticated:amina")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new CustomEvent("kiut:session-expired"));
    });

    expect(await screen.findByText("anonymous:none")).toBeInTheDocument();
    expect(window.sessionStorage.getItem(SESSION_NOTICE_KEY)).toContain("session expired");
  });

  it("checks the session again when restoring from browser back-forward cache", async () => {
    mocks.getSession.mockResolvedValueOnce(sessionPayload);
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(await screen.findByText("authenticated:amina")).toBeInTheDocument();

    mocks.getSession.mockRejectedValueOnce(
      new ApiError(401, "AUTHENTICATION_REQUIRED", "Authentication required."),
    );
    const event = new Event("pageshow");
    Object.defineProperty(event, "persisted", { value: true });
    act(() => {
      window.dispatchEvent(event);
    });

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("anonymous:none"));
  });

  it("clears local authentication state even if the logout request fails", async () => {
    mocks.getSession.mockResolvedValue(sessionPayload);
    mocks.logout.mockRejectedValue(new ApiError(0, "NETWORK_ERROR", "Offline"));
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(await screen.findByText("authenticated:amina")).toBeInTheDocument();

    const probe = (window as unknown as { __probe?: { logout: () => Promise<void> } }).__probe;
    await act(async () => {
      await probe?.logout();
    });

    expect(await screen.findByText("anonymous:none")).toBeInTheDocument();
  });
});
