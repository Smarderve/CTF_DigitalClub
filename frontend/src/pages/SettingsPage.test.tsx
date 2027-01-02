import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getProfile: vi.fn(),
  updateProfile: vi.fn(),
  deleteAccount: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: {
      getProfile: mocks.getProfile,
      updateProfile: mocks.updateProfile,
      deleteAccount: mocks.deleteAccount,
    },
  };
});

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      is_administrator: false,
      user: { email: "amina@example.ac.tz", username: "amina", full_name: "Amina Juma" },
    },
    refreshSession: vi.fn(),
    logout: mocks.logout,
  }),
}));

vi.mock("../components/AppShell", () => ({
  default: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock("../notifications/NotificationContext", () => ({
  useOptionalNotifications: () => null,
}));

import { ApiError } from "../api/client";
import SettingsPage from "./SettingsPage";

const profile = {
  id: 1,
  username: "amina",
  first_name: "Amina",
  last_name: "Juma",
  full_name: "Amina Juma",
  email: "amina@example.ac.tz",
  phone_number: "+255700000000",
  gender: "FEMALE" as const,
  gender_label: "Female",
  avatar_url: null,
  avatar_variant: null,
  public_listing_opt_out: false,
  account_category: "COMPETITOR" as const,
  account_status: "ACTIVE",
  email_verified: true,
  pending_email: null,
  university: {
    id: 7,
    short_name: "KIUT",
    name: "Kampala International University in Tanzania",
  },
};

function LoginNotice() {
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice ?? "";
  return <div data-testid="login-notice">{notice}</div>;
}

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={["/settings?section=account"]}>
      <Routes>
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/login" element={<LoginNotice />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SettingsPage account section", () => {
  it("shows university as read-only and omits it from profile updates", async () => {
    mocks.getProfile.mockResolvedValue(profile);
    mocks.updateProfile.mockResolvedValue({ ...profile, first_name: "Aminah", full_name: "Aminah Juma" });

    renderSettings();
    const university = await screen.findByLabelText("College or university");
    expect(university).toHaveValue("KIUT — Kampala International University in Tanzania");
    expect(university).toHaveAttribute("readonly");
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText(/cannot be changed here or through the API/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Aminah" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(mocks.updateProfile).toHaveBeenCalledTimes(1));
    const payload = mocks.updateProfile.mock.calls[0][0];
    expect(payload.first_name).toBe("Aminah");
    expect(payload).not.toHaveProperty("university");
    expect(payload).not.toHaveProperty("other_university");
  });

  it("requires the confirmation dialog, password, and explicit checkbox before deleting", async () => {
    mocks.getProfile.mockResolvedValue(profile);
    mocks.deleteAccount.mockRejectedValueOnce(
      new ApiError(400, "VALIDATION_ERROR", "Some fields are invalid.", {
        fields: { current_password: ["The current password is not correct."] },
      }),
    );

    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    expect(screen.getByRole("dialog", { name: "Delete your account permanently?" })).toBeInTheDocument();
    expect(screen.getByText(/This action cannot be undone/i)).toBeInTheDocument();
    expect(screen.getByText(/Competition submissions, scores, certificates/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Permanently delete account" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "Wrong-Password-123" } });
    fireEvent.click(screen.getByLabelText(/deleting my account is permanent/i));
    expect(screen.getByRole("button", { name: "Permanently delete account" })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: "Permanently delete account" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("The current password is not correct.");
    expect(mocks.deleteAccount).toHaveBeenCalledWith("Wrong-Password-123", true);
    expect(mocks.logout).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("signs out and redirects to login with a confirmation after deletion", async () => {
    mocks.getProfile.mockResolvedValue(profile);
    mocks.deleteAccount.mockResolvedValue(undefined);
    mocks.logout.mockResolvedValue(undefined);

    renderSettings();
    fireEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    fireEvent.change(screen.getByLabelText("Current password"), {
      target: { value: "Correct-Horse-Battery-9" },
    });
    fireEvent.click(screen.getByLabelText(/deleting my account is permanent/i));
    fireEvent.click(screen.getByRole("button", { name: "Permanently delete account" }));

    await waitFor(() => expect(mocks.deleteAccount).toHaveBeenCalledWith("Correct-Horse-Battery-9", true));
    await waitFor(() => expect(mocks.logout).toHaveBeenCalledTimes(1));
    expect(await screen.findByTestId("login-notice")).toHaveTextContent(
      "Your account was permanently deleted and all sessions were signed out.",
    );
  });

  it("does not show the danger zone to administrators", async () => {
    const adminProfile = { ...profile, account_category: "ADMINISTRATOR" as const };
    mocks.getProfile.mockResolvedValue(adminProfile);
    const spy = vi.spyOn(await import("../auth/AuthContext"), "useAuth").mockReturnValue({
      session: {
        is_administrator: true,
        user: { email: "admin@example.ac.tz", username: "admin", full_name: "Admin User" },
      },
      refreshSession: vi.fn(),
      logout: mocks.logout,
    } as never);
    renderSettings();
    expect(await screen.findByText("Personal details")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete account" })).not.toBeInTheDocument();
    spy.mockRestore();
  });
});
