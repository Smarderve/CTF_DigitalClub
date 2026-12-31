import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  forgotPassword: vi.fn(),
  resetPassword: vi.fn(),
  confirmEmailVerification: vi.fn(),
  refreshSession: vi.fn(),
}));

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../api/client")>();
  return {
    ...actual,
    api: {
      forgotPassword: mocks.forgotPassword,
      resetPassword: mocks.resetPassword,
      confirmEmailVerification: mocks.confirmEmailVerification,
    },
  };
});

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ session: null, refreshSession: mocks.refreshSession }),
}));

import ForgotPasswordPage from "./ForgotPasswordPage";
import ResetPasswordPage from "./ResetPasswordPage";
import VerifyEmailPage from "./VerifyEmailPage";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  window.sessionStorage.clear();
});

function renderAt(path: string, element: React.ReactElement) {
  render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
}

describe("ForgotPasswordPage", () => {
  it("validates empty and malformed identifiers without calling the API", () => {
    renderAt("/forgot-password", <ForgotPasswordPage />);
    fireEvent.click(screen.getByRole("button", { name: "Send reset instructions" }));
    expect(screen.getByText("Enter your username or email address.")).toBeInTheDocument();
    expect(mocks.forgotPassword).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Username or email address"), { target: { value: "amina@" } });
    fireEvent.click(screen.getByRole("button", { name: "Send reset instructions" }));
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(mocks.forgotPassword).not.toHaveBeenCalled();
  });

  it("shows the generic response and clears the identifier after sending", async () => {
    mocks.forgotPassword.mockResolvedValue({
      message: "If an account matches those details, a reset link has been sent.",
    });
    renderAt("/forgot-password", <ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText("Username or email address"), {
      target: { value: "amina@example.ac.tz" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send reset instructions" }));

    expect(await screen.findByRole("status")).toHaveTextContent("If an account matches those details");
    expect(screen.getByLabelText("Username or email address")).toHaveValue("");
    expect(mocks.forgotPassword).toHaveBeenCalledWith("amina@example.ac.tz");
  });
});

describe("ResetPasswordPage", () => {
  it("rejects short passwords and mismatches on the client", async () => {
    renderAt("/reset-password?token=reset-token", <ResetPasswordPage />);
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("This password is too short. It must contain at least 15 characters.")).toBeInTheDocument();
    expect(mocks.resetPassword).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("New password"), {
      target: { value: "Correct-Horse-Battery-2026" },
    });
    fireEvent.change(screen.getByLabelText("Confirm new password"), {
      target: { value: "Correct-Horse-Battery-2027" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));
    expect(await screen.findByText("The passwords do not match.")).toBeInTheDocument();
    expect(mocks.resetPassword).not.toHaveBeenCalled();
  });

  it("submits the token and clears password fields after success", async () => {
    mocks.resetPassword.mockResolvedValue({ message: "Password reset." });
    renderAt("/reset-password?token=reset-token", <ResetPasswordPage />);
    const password = "Correct-Horse-Battery-2026";
    fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
    fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: password } });
    fireEvent.click(screen.getByRole("button", { name: "Reset password" }));

    expect(await screen.findByText(/Your password was reset and other sessions were signed out/)).toBeInTheDocument();
    expect(mocks.resetPassword).toHaveBeenCalledWith("reset-token", password, password);
    expect(screen.queryByLabelText("New password")).not.toBeInTheDocument();
  });
});

describe("VerifyEmailPage", () => {
  it("confirms the email token once and shows success", async () => {
    mocks.confirmEmailVerification.mockResolvedValue({ message: "Email verified.", email_verified: true });
    renderAt("/verify-email?token=verify-token", <VerifyEmailPage />);
    expect(await screen.findByRole("status")).toHaveTextContent("Your email address is verified.");
    await waitFor(() => expect(mocks.confirmEmailVerification).toHaveBeenCalledTimes(1));
    expect(mocks.confirmEmailVerification).toHaveBeenCalledWith("verify-token");
  });

  it("shows an error when the token is missing", () => {
    renderAt("/verify-email", <VerifyEmailPage />);
    expect(screen.getByRole("alert")).toHaveTextContent("verification link is incomplete");
    expect(mocks.confirmEmailVerification).not.toHaveBeenCalled();
  });
});
