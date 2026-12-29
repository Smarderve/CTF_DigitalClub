import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoadingScreen, { BOOT_EXIT_MS, BOOT_SLOW_MS, BOOT_STALLED_MS } from "./LoadingScreen";
import { DIGITAL_CLUB_LOGO_TRANSPARENT } from "../brand";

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
  mockMatchMedia(false);
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Initial loading experience", () => {
  it("renders the official logo, circuit environment and honest status", () => {
    const { container } = render(<LoadingScreen />);
    const root = container.querySelector(".ctf-boot") as HTMLElement;

    expect(root).toBeInTheDocument();
    expect(root).toHaveAttribute("role", "status");
    expect(root).toHaveAttribute("aria-label", "Loading KIUT Cyber Competition");
    expect(root).toHaveAttribute("data-phase", "active");
    expect(root).toHaveAttribute("aria-busy", "true");

    const logo = container.querySelector(".ctf-boot-logo img") as HTMLImageElement;
    expect(logo).toHaveAttribute("src", DIGITAL_CLUB_LOGO_TRANSPARENT);
    expect(logo).toHaveAttribute("alt", "KIUT Digital Club");
    expect(logo).toHaveAttribute("width", "447");
    expect(logo).toHaveAttribute("height", "295");

    expect(container.querySelectorAll(".ctf-boot-circuit")).toHaveLength(4);
    expect(container.querySelectorAll(".ctf-boot-pulse")).toHaveLength(2);
    expect(container.querySelectorAll(".ctf-boot-node")).toHaveLength(4);
    expect(container.querySelectorAll(".ctf-boot-packet")).toHaveLength(0);
    expect(container.querySelectorAll(".ctf-boot-ring-arc")).toHaveLength(1);
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it("shows slow connection feedback and a recovery action without fake progress", () => {
    const onRetry = vi.fn();
    render(<LoadingScreen onRetry={onRetry} />);

    act(() => {
      vi.advanceTimersByTime(BOOT_SLOW_MS - 1);
    });
    expect(screen.queryByText("Still checking your session…")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText("Still checking your session…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BOOT_STALLED_MS - BOOT_SLOW_MS);
    });
    expect(screen.getByText("Connection is taking longer than expected")).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: "Try again" });
    fireEvent.click(retry);

    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(BOOT_SLOW_MS - 1);
    });
    expect(screen.queryByText("Still checking your session…")).not.toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByText("Still checking your session…")).toBeInTheDocument();
  });

  it("leaves smoothly when ready without waiting for a fixed animation cycle", () => {
    const onExited = vi.fn();
    const { container, rerender } = render(<LoadingScreen onExited={onExited} />);

    act(() => {
      vi.advanceTimersByTime(180);
    });
    expect(onExited).not.toHaveBeenCalled();

    rerender(<LoadingScreen ready onExited={onExited} />);
    const root = container.querySelector(".ctf-boot") as HTMLElement;
    expect(root).toHaveClass("is-leaving");
    expect(root).toHaveAttribute("data-phase", "leaving");
    expect(root).toHaveAttribute("aria-busy", "false");

    act(() => {
      vi.advanceTimersByTime(BOOT_EXIT_MS - 1);
    });
    expect(onExited).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onExited).toHaveBeenCalledTimes(1);
  });

  it("keeps the logo and a clear static loader when reduced motion is requested", () => {
    mockMatchMedia(true);
    const onExited = vi.fn();
    const { container, rerender } = render(<LoadingScreen onExited={onExited} />);
    const root = container.querySelector(".ctf-boot") as HTMLElement;

    expect(root).toHaveClass("is-reduced");
    expect(root).toHaveAttribute("data-reduced", "true");
    expect(container.querySelector(".ctf-boot-logo img")).toHaveAttribute("src", DIGITAL_CLUB_LOGO_TRANSPARENT);
    expect(container.querySelectorAll(".ctf-boot-pulse")).toHaveLength(0);
    expect(container.querySelectorAll(".ctf-boot-packet")).toHaveLength(0);
    expect(container.querySelectorAll(".ctf-boot-circuit")).toHaveLength(4);
    expect(screen.getByText("Checking your session…")).toBeInTheDocument();

    rerender(<LoadingScreen ready onExited={onExited} />);
    expect(root).toHaveClass("is-leaving");
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(onExited).toHaveBeenCalledTimes(1);
  });
});
