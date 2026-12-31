import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api/client";

const mocks = vi.hoisted(() => ({ login: vi.fn() }));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ login: mocks.login }),
}));

import LoginPage from "./LoginPage";
import { AuthLayout } from "../components/Layout";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPage() {
  render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

function fill(identifier: string, password: string) {
  fireEvent.change(screen.getByLabelText("Email or username"), { target: { value: identifier } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
}

describe("LoginPage validation and errors", () => {
  it("points the Back to Website link to the official Digital Club website", () => {
    render(
      <MemoryRouter>
        <AuthLayout title="Login">
          <LoginPage />
        </AuthLayout>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Digital Club website" });
    expect(link).toHaveAttribute("href", "https://digitalclub.kiut.ac.tz/");
    expect(link.getAttribute("href")).not.toContain("vercel");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(false);
    expect(link).toHaveAttribute("href", "https://digitalclub.kiut.ac.tz/");
  });

  it("shows field-level required errors for empty inputs without calling the API", () => {
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect(screen.getByText("Enter your username or email address.")).toBeInTheDocument();
    expect(screen.getByText("Enter your password.")).toBeInTheDocument();
    expect(screen.getByLabelText("Email or username")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it("identifies a malformed email address before submitting", () => {
    renderPage();
    fill("amina@", "Correct-Horse-Battery-9");
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.queryByText("Enter your password.")).not.toBeInTheDocument();
    expect(mocks.login).not.toHaveBeenCalled();
  });

  it("shows a safe invalid-credentials message for a valid-looking identifier", async () => {
    mocks.login.mockRejectedValue(
      new ApiError(401, "INVALID_CREDENTIALS", "Incorrect username, email or password."),
    );
    renderPage();
    fill("amina@example.ac.tz", "Wrong-Password-1234");
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect username, email or password.");
    expect(screen.queryByText(/not registered/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(screen.getByLabelText("Email or username")).toHaveValue("amina@example.ac.tz");
  });

  it("provides a working password visibility control and forgot-password link", () => {
    renderPage();
    const password = screen.getByLabelText("Password");
    expect(password).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Show password" }));
    expect(password).toHaveAttribute("type", "text");
    fireEvent.click(screen.getByRole("button", { name: "Hide password" }));
    expect(password).toHaveAttribute("type", "password");
    expect(screen.getByRole("link", { name: "Forgot password?" })).toHaveAttribute("href", "/forgot-password");
  });

  it("shows a retry message instead of invalid credentials when the network fails", async () => {
    mocks.login.mockRejectedValue(
      new ApiError(0, "NETWORK_ERROR", "Unable to connect. Please try again."),
    );
    renderPage();
    fill("amina", "Correct-Horse-Battery-9");
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Unable to connect. Please try again.",
    );
    expect(screen.queryByText(/incorrect username/i)).not.toBeInTheDocument();
  });

  it("shows a retry message instead of invalid credentials when the server fails", async () => {
    mocks.login.mockRejectedValue(
      new ApiError(503, "SERVICE_UNAVAILABLE", "Internal traceback should not appear"),
    );
    renderPage();
    fill("amina", "Correct-Horse-Battery-9");
    fireEvent.click(screen.getByRole("button", { name: "Login" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The service is temporarily unavailable. Wait a moment and try again.",
      );
    });
    expect(screen.queryByText(/internal traceback/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/incorrect username/i)).not.toBeInTheDocument();
  });
});
