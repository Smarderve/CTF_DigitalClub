import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OnboardingTour, { type TourStep } from "./OnboardingTour";

const steps: TourStep[] = [
  { target: "one", title: "First step", body: "First body" },
  { target: "two", title: "Second step", body: "Second body" },
];

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("OnboardingTour", () => {
  it("moves with Next and Back and finishes on the last step", () => {
    render(<OnboardingTour steps={steps} onFinish={vi.fn()} onSkip={vi.fn()} />);
    expect(screen.getByText("First step")).toBeInTheDocument();
    expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Second step")).toBeInTheDocument();
    expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("First step")).toBeInTheDocument();
  });

  it("calls onFinish on the last step and onSkip from Skip", () => {
    const onFinish = vi.fn();
    const onSkip = vi.fn();
    render(<OnboardingTour steps={steps} onFinish={onFinish} onSkip={onSkip} />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(onFinish).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });
});
