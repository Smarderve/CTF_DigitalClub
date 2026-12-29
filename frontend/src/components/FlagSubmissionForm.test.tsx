import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  submitFlag: vi.fn(),
  playFlagFeedbackSound: vi.fn(() => true),
  settings: {
    sound_enabled: true,
    disabled_categories: [] as string[],
  },
}));

vi.mock("../api/client", () => ({
  ApiError: class ApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  },
  api: { submitFlag: mocks.submitFlag },
}));

vi.mock("../notifications/notificationSound", () => ({
  playFlagFeedbackSound: mocks.playFlagFeedbackSound,
}));

vi.mock("../notifications/NotificationContext", () => ({
  useOptionalNotifications: () => ({ settings: mocks.settings }),
}));

import { ApiError } from "../api/client";
import FlagSubmissionForm from "./FlagSubmissionForm";

function setReducedMotion(matches: boolean) {
  const media = {
    matches,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    configurable: true,
    value: vi.fn(() => media),
  });
}

function challenge(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    title: "Layered Welcome",
    solved: false,
    timer_status: "ACTIVE",
    ...overrides,
  } as never;
}

function submission(overrides: Record<string, unknown> = {}) {
  return {
    result: "CORRECT",
    correct: true,
    duplicate: false,
    message: "Flag accepted.",
    points_awarded: 100,
    base_points: 100,
    first_blood: false,
    first_blood_bonus: 0,
    time_spent_seconds: 60,
    total_score: 100,
    submission_id: 11,
    ...overrides,
  };
}

async function submitFlag(value = "FLAG{TEST_VALUE}") {
  const input = screen.getByLabelText("Flag");
  fireEvent.change(input, { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "Submit flag" }));
  return input;
}

beforeEach(() => {
  mocks.settings.sound_enabled = true;
  mocks.settings.disabled_categories = [];
  setReducedMotion(false);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("FlagSubmissionForm feedback", () => {
  it("shakes once with a red state and X icon for an incorrect flag, keeps text, and clears on edit", async () => {
    mocks.submitFlag.mockResolvedValue(
      submission({ result: "INCORRECT", correct: false, points_awarded: 0, base_points: 0, submission_id: null }),
    );
    render(<FlagSubmissionForm challenge={challenge()} />);

    const input = await submitFlag("FLAG{wrong}");
    expect(await screen.findByText("Incorrect flag. Try again.")).toBeInTheDocument();
    const wrapper = input.closest(".ctf-flag-input-wrap") as HTMLElement;
    expect(wrapper).toHaveClass("is-incorrect");
    expect(wrapper).toHaveClass("is-shaking");
    expect(wrapper).toHaveAttribute("data-shake-count", "1");
    expect(screen.getByTestId("flag-error-icon")).toBeInTheDocument();
    expect(input).toHaveValue("FLAG{wrong}");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledTimes(1);
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledWith("INCORRECT");

    await waitFor(() => expect(wrapper).not.toHaveClass("is-shaking"));

    fireEvent.change(input, { target: { value: "FLAG{wrong2" } });
    expect(screen.queryByText("Incorrect flag. Try again.")).not.toBeInTheDocument();
    expect(screen.queryByTestId("flag-error-icon")).not.toBeInTheDocument();
    expect(wrapper).not.toHaveClass("is-incorrect");
    expect(input).toHaveValue("FLAG{wrong2");
    expect(input).toHaveAttribute("aria-invalid", "false");
  });

  it("does not trigger incorrect-flag feedback for network or rate-limit failures", async () => {
    mocks.submitFlag.mockRejectedValueOnce(new Error("Failed to fetch"));
    render(<FlagSubmissionForm challenge={challenge()} />);
    const input = await submitFlag("FLAG{still_here}");
    expect(
      await screen.findByText("Flag could not be submitted. Check your connection and try again."),
    ).toBeInTheDocument();
    const wrapper = input.closest(".ctf-flag-input-wrap") as HTMLElement;
    expect(wrapper).not.toHaveClass("is-incorrect");
    expect(wrapper).not.toHaveClass("is-shaking");
    expect(screen.queryByTestId("flag-error-icon")).not.toBeInTheDocument();
    expect(screen.queryByText("Incorrect flag. Try again.")).not.toBeInTheDocument();
    expect(input).toHaveValue("FLAG{still_here}");
    expect(mocks.playFlagFeedbackSound).not.toHaveBeenCalled();

    mocks.submitFlag.mockRejectedValueOnce(new ApiError(429, "RATE_LIMITED", "Too many submissions. Wait a minute and try again."));
    fireEvent.click(screen.getByRole("button", { name: "Submit flag" }));
    expect(await screen.findByText("Too many submissions. Wait a minute and try again.")).toBeInTheDocument();
    expect(wrapper).not.toHaveClass("is-incorrect");
    expect(wrapper).not.toHaveClass("is-shaking");
    expect(screen.queryByTestId("flag-error-icon")).not.toBeInTheDocument();
    expect(mocks.playFlagFeedbackSound).not.toHaveBeenCalled();
  });

  it("shows green success state and ordinary solve celebration without First Blood wording", async () => {
    const onSolved = vi.fn();
    mocks.submitFlag.mockResolvedValue(submission({ first_blood: false, points_awarded: 100 }));
    render(<FlagSubmissionForm challenge={challenge()} onSolved={onSolved} />);

    const input = await submitFlag();
    expect(await screen.findByText("Correct flag! Challenge conquered.")).toBeInTheDocument();
    const wrapper = input.closest(".ctf-flag-input-wrap") as HTMLElement;
    expect(wrapper).toHaveClass("is-success");
    expect(screen.getByTestId("flag-success-icon")).toBeInTheDocument();
    expect(input).toBeDisabled();
    expect(screen.getByRole("button", { name: "Submit flag" })).toBeDisabled();
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledTimes(1);
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledWith("CORRECT");
    expect(onSolved).toHaveBeenCalledTimes(1);

    const celebration = await waitFor(() => {
      const node = document.querySelector('[data-celebration="solve"]');
      expect(node).not.toBeNull();
      return node as HTMLElement;
    });
    expect(celebration).toHaveAttribute("data-celebration", "solve");
    expect(within(celebration).getByText("CHALLENGE CONQUERED!")).toBeInTheDocument();
    expect(celebration).toHaveTextContent("You've successfully solved Layered Welcome.");
    expect(within(celebration).queryByText(/FIRST BLOOD/i)).not.toBeInTheDocument();
    expect(within(celebration).queryByText("YOU GOT THERE FIRST!")).not.toBeInTheDocument();

    // A duplicate submit attempt cannot rerun validation, sound, or the celebration.
    fireEvent.submit(input.closest("form") as HTMLFormElement);
    expect(mocks.submitFlag).toHaveBeenCalledTimes(1);
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("CHALLENGE CONQUERED!")).toHaveLength(1);

    fireEvent.click(screen.getByRole("button", { name: "Dismiss celebration" }));
    expect(screen.queryByText("CHALLENGE CONQUERED!")).not.toBeInTheDocument();
    expect(screen.getByText("Correct flag! Challenge conquered.")).toBeInTheDocument();
  });

  it("shows the dedicated First Blood celebration only when the backend confirms first_blood", async () => {
    const onSolved = vi.fn();
    mocks.submitFlag.mockResolvedValue(
      submission({ first_blood: true, first_blood_bonus: 25, points_awarded: 125, submission_id: 42 }),
    );
    render(<FlagSubmissionForm challenge={challenge()} onSolved={onSolved} />);

    await submitFlag();
    const dialog = await screen.findByRole("dialog", { name: "FIRST BLOOD" });
    expect(dialog).toHaveAttribute("data-celebration", "first_blood");
    expect(within(dialog).getByText("YOU GOT THERE FIRST!")).toBeInTheDocument();
    expect(dialog).toHaveTextContent("You are the first competitor to conquer Layered Welcome.");
    expect(within(dialog).getByText("+125 points · +25 First Blood bonus")).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole("button", { name: "Continue" })).toHaveFocus());
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledTimes(1);
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledWith("FIRST_BLOOD");
    expect(screen.getByTestId("flag-success-icon")).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole("button", { name: "Continue" }));
    expect(screen.queryByRole("dialog", { name: "FIRST BLOOD" })).not.toBeInTheDocument();
    expect(screen.getByText("Correct flag! Challenge conquered.")).toBeInTheDocument();
  });

  it("never shows First Blood for a later solver", async () => {
    mocks.submitFlag.mockResolvedValue(submission({ first_blood: false, points_awarded: 100 }));
    render(<FlagSubmissionForm challenge={challenge({ solve_count: 3 })} />);
    await submitFlag();
    expect(await screen.findByText("CHALLENGE CONQUERED!")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "FIRST BLOOD" })).not.toBeInTheDocument();
    expect(screen.queryByText("YOU GOT THERE FIRST!")).not.toBeInTheDocument();
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledWith("CORRECT");
  });

  it("does not celebrate or play sound for a duplicate backend response", async () => {
    const onSolved = vi.fn();
    mocks.submitFlag.mockResolvedValue(
      submission({ result: "DUPLICATE", correct: false, duplicate: true, points_awarded: 0, submission_id: null }),
    );
    render(<FlagSubmissionForm challenge={challenge()} onSolved={onSolved} />);
    await submitFlag("FLAG{already}");
    expect(await screen.findByText("You have already solved this challenge.")).toBeInTheDocument();
    expect(screen.queryByText("CHALLENGE CONQUERED!")).not.toBeInTheDocument();
    expect(screen.queryByText("FIRST BLOOD")).not.toBeInTheDocument();
    expect(mocks.playFlagFeedbackSound).not.toHaveBeenCalled();
    expect(onSolved).toHaveBeenCalledTimes(1);
  });

  it("respects sound disabled and disabled CHALLENGES category while keeping visual feedback", async () => {
    mocks.settings.sound_enabled = false;
    mocks.submitFlag.mockResolvedValue(submission({ first_blood: true, first_blood_bonus: 25, points_awarded: 125 }));
    render(<FlagSubmissionForm challenge={challenge()} />);
    await submitFlag();
    expect(await screen.findByRole("dialog", { name: "FIRST BLOOD" })).toBeInTheDocument();
    expect(mocks.playFlagFeedbackSound).not.toHaveBeenCalled();
    cleanup();

    mocks.settings.sound_enabled = true;
    mocks.settings.disabled_categories = ["CHALLENGES"];
    mocks.submitFlag.mockResolvedValue(submission({ result: "INCORRECT", correct: false, points_awarded: 0 }));
    render(<FlagSubmissionForm challenge={challenge()} />);
    await submitFlag("FLAG{wrong}");
    expect(await screen.findByText("Incorrect flag. Try again.")).toBeInTheDocument();
    expect(mocks.playFlagFeedbackSound).not.toHaveBeenCalled();
  });

  it("keeps equivalent static feedback and omits particles when reduced motion is requested", async () => {
    setReducedMotion(true);
    mocks.submitFlag.mockResolvedValue(submission({ first_blood: true, first_blood_bonus: 25, points_awarded: 125 }));
    const { container } = render(<FlagSubmissionForm challenge={challenge()} />);
    await submitFlag();
    const dialog = await screen.findByRole("dialog", { name: "FIRST BLOOD" });
    expect(dialog.querySelector(".ctf-celebration-card")).toHaveClass("is-reduced-motion");
    expect(dialog.querySelector(".ctf-celebration-particles")).not.toBeInTheDocument();
    expect(within(dialog).getByText("FIRST BLOOD")).toBeInTheDocument();
    expect(within(dialog).getByText("YOU GOT THERE FIRST!")).toBeInTheDocument();
    expect(container.querySelector(".is-shaking")).not.toBeInTheDocument();
  });

  it("does not accept an unexpected response or celebrate without a confirmed boolean result", async () => {
    mocks.submitFlag.mockResolvedValue({ message: "something else" });
    render(<FlagSubmissionForm challenge={challenge()} />);
    await submitFlag();
    expect(
      await screen.findByText("The server returned an unexpected response. Please try again."),
    ).toBeInTheDocument();
    expect(screen.queryByText("CHALLENGE CONQUERED!")).not.toBeInTheDocument();
    expect(screen.queryByText("FIRST BLOOD")).not.toBeInTheDocument();
    expect(mocks.playFlagFeedbackSound).not.toHaveBeenCalled();
  });

  it("shows already-solved feedback instead of the form for a solved challenge", () => {
    render(<FlagSubmissionForm challenge={challenge({ solved: true })} />);
    expect(screen.getByText("You already solved this challenge.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Flag")).not.toBeInTheDocument();
  });

  it("auto-dismisses the ordinary celebration after its short sequence", async () => {
    mocks.submitFlag.mockResolvedValue(submission({ first_blood: false, points_awarded: 100 }));
    render(<FlagSubmissionForm challenge={challenge()} />);
    await submitFlag();
    expect(await screen.findByText("CHALLENGE CONQUERED!")).toBeInTheDocument();
    await waitFor(
      () => expect(screen.queryByText("CHALLENGE CONQUERED!")).not.toBeInTheDocument(),
      { timeout: 3200 },
    );
    expect(screen.getByText("Correct flag! Challenge conquered.")).toBeInTheDocument();
  });

  it("re-enables resubmission after an incorrect attempt and shakes once per confirmed incorrect response", async () => {
    mocks.submitFlag
      .mockResolvedValueOnce(submission({ result: "INCORRECT", correct: false, points_awarded: 0 }))
      .mockResolvedValueOnce(submission({ result: "INCORRECT", correct: false, points_awarded: 0 }));
    render(<FlagSubmissionForm challenge={challenge()} />);
    const input = await submitFlag("FLAG{one}");
    expect(await screen.findByText("Incorrect flag. Try again.")).toBeInTheDocument();
    const wrapper = input.closest(".ctf-flag-input-wrap") as HTMLElement;
    expect(wrapper).toHaveAttribute("data-shake-count", "1");
    await waitFor(() => expect(wrapper).not.toHaveClass("is-shaking"));

    fireEvent.click(screen.getByRole("button", { name: "Submit flag" }));
    await waitFor(() => expect(mocks.submitFlag).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(wrapper).toHaveAttribute("data-shake-count", "2"));
    expect(wrapper).toHaveClass("is-shaking");
    expect(mocks.playFlagFeedbackSound).toHaveBeenCalledTimes(2);
  });
});
