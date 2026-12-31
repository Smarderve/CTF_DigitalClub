import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useEffect, useState } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  getTourState: vi.fn(),
  updateTourState: vi.fn(),
  getChallenges: vi.fn(),
  getDashboard: vi.fn(),
  startChallenge: vi.fn(),
  submitFlag: vi.fn(),
  downloadAttachment: vi.fn(),
  downloadTicket: vi.fn(),
  logout: vi.fn(),
  checkInTicket: vi.fn(),
  publishAnnouncement: vi.fn(),
  updateAdminSettings: vi.fn(),
  grantAdminAccess: vi.fn(),
}));

const authState = vi.hoisted(() => ({ session: null as null | Record<string, unknown> }));

vi.mock("../api/client", () => ({ api: apiMock }));
vi.mock("../auth/AuthContext", () => ({ useAuth: () => ({ session: authState.session }) }));

import GuidedTourProvider from "./GuidedTourProvider";
import { useGuidedTour } from "./GuidedTourContext";
import { getTourDefinition } from "./registry";
import { TOUR_ACCOUNT_MENU_EVENT, TOUR_MOBILE_NAV_EVENT, normalizeSegments, type TourRole } from "./types";

function emptyServerState(role: "COMPETITOR" | "GUEST" | "ADMIN") {
  return {
    role,
    version: "1",
    completed: false,
    dismissed: false,
    started: false,
    last_step: 0,
    updated_at: null,
    completed_at: null,
  };
}

function competitorSession() {
  return {
    is_administrator: false,
    user: { id: 7, username: "amina", email: "amina@example.ac.tz", account_category: "COMPETITOR" },
  };
}

function guestSession() {
  return {
    is_administrator: false,
    user: { id: 9, username: "guest", email: "guest@example.ac.tz", account_category: "GUEST" },
  };
}

function adminSession() {
  return {
    is_administrator: true,
    user: { id: 3, username: "admin", email: "admin@example.ac.tz", account_category: "ADMINISTRATOR" },
    permissions: ["event.configure", "participant.manage"],
  };
}

function uniqueTargets(role: TourRole): string[] {
  const definition = getTourDefinition(role);
  return Array.from(
    new Set(definition.steps.flatMap((step) => normalizeSegments(step).map((segment) => segment.target))),
  );
}

function expectedTitles(role: TourRole): string[] {
  const definition = getTourDefinition(role);
  return definition.steps.flatMap((step) =>
    normalizeSegments(step).map((segment) => segment.title ?? step.title),
  );
}

function TourHarness({ role = "competitor" as TourRole, omitTargets = [] as string[] }) {
  const location = useLocation();
  const tour = useGuidedTour();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  useEffect(() => {
    const onAccountMenu = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setAccountMenuOpen(detail.open);
    };
    window.addEventListener(TOUR_ACCOUNT_MENU_EVENT, onAccountMenu);
    return () => window.removeEventListener(TOUR_ACCOUNT_MENU_EVENT, onAccountMenu);
  }, []);

  const targets = uniqueTargets(role);
  return (
    <div>
      <p data-testid="path">{location.pathname}</p>
      <p data-testid="tour-state">
        {`${tour.state.completed}|${tour.state.started}|${tour.state.dismissed}|${tour.state.last_step}`}
      </p>
      <button type="button" onClick={tour.openHelp}>
        Open help test
      </button>
      {targets
        .filter((target) => !omitTargets.includes(target))
        .filter((target) => !target.endsWith("-account-menu") || accountMenuOpen)
        .map((target) => (
          <div key={target} data-tour={target} style={{ width: 200, height: 80 }}>
            {target}
          </div>
        ))}
    </div>
  );
}

function MobileHarness() {
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  useEffect(() => {
    const onMobileNav = (event: Event) => {
      const detail = (event as CustomEvent<{ open?: boolean }>).detail;
      if (typeof detail?.open === "boolean") setMobileOpen(detail.open);
    };
    window.addEventListener(TOUR_MOBILE_NAV_EVENT, onMobileNav);
    return () => window.removeEventListener(TOUR_MOBILE_NAV_EVENT, onMobileNav);
  }, []);
  return (
    <div>
      <p data-testid="path">{location.pathname}</p>
      <div data-tour="competitor-dashboard-hero" style={{ width: 200, height: 80 }}>
        Hero
      </div>
      {mobileOpen && (
        <div data-tour="competitor-sidebar" style={{ width: 200, height: 80 }}>
          Mobile drawer sidebar
        </div>
      )}
    </div>
  );
}

function DelayedHarness() {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setMounted(true), 120);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div>
      {mounted && (
        <div data-tour="competitor-dashboard-hero" style={{ width: 200, height: 80 }}>
          Delayed dashboard
        </div>
      )}
    </div>
  );
}

async function waitForTitle(title: string) {
  await waitFor(
    () => {
      const dialog = screen.queryByRole("dialog");
      if (!dialog) throw new Error("Tour tooltip is not visible yet");
      expect(within(dialog).getByText(title)).toBeInTheDocument();
    },
    { timeout: 3000 },
  );
}

async function startWalkthrough() {
  const welcome = await screen.findByRole("dialog", { name: "Welcome to KIUT Cyber Competition" }, { timeout: 3000 });
  fireEvent.click(within(welcome).getByRole("button", { name: "Start walkthrough" }));
}

async function finishCurrentTour() {
  await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Finish walkthrough" })).toBeInTheDocument(), {
    timeout: 3000,
  });
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Finish walkthrough" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}

beforeEach(() => {
  window.localStorage.clear();
  window.innerWidth = 1280;
  window.innerHeight = 800;
  authState.session = competitorSession();
  vi.clearAllMocks();
  apiMock.getTourState.mockResolvedValue(emptyServerState("COMPETITOR"));
  apiMock.updateTourState.mockImplementation(async (payload) => ({ ...emptyServerState("COMPETITOR"), ...payload }));
  apiMock.getChallenges.mockResolvedValue({ challenges: [{ id: 42 }], count: 1 });
  apiMock.getDashboard.mockResolvedValue({ event: { slug: "kiut-2026" } });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    () =>
      ({
        x: 120,
        y: 140,
        top: 140,
        left: 120,
        right: 360,
        bottom: 220,
        width: 240,
        height: 80,
        toJSON: () => ({}),
      }) as DOMRect,
  );
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("GuidedTourProvider", () => {
  it("shows the welcome modal on the first eligible visit, runs all 13 competitor steps and segments, and completes", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );

    const welcome = await screen.findByRole("dialog", { name: "Welcome to KIUT Cyber Competition" }, { timeout: 3000 });
    expect(within(welcome).getByRole("heading", { name: "Welcome to KIUT Cyber Competition" })).toBeInTheDocument();
    expect(within(welcome).getByText("Your competition experience starts here.")).toBeInTheDocument();
    expect(within(welcome).getByText(/About 3 minutes/)).toBeInTheDocument();
    expect(within(welcome).getByText("13 steps")).toBeInTheDocument();
    expect(apiMock.getTourState).toHaveBeenCalledWith("1");

    fireEvent.click(within(welcome).getByRole("button", { name: "Start walkthrough" }));
    const titles = expectedTitles("competitor");
    const seenPaths: string[] = [];
    await waitForTitle("Your competition headquarters");
    seenPaths.push(screen.getByTestId("path").textContent ?? "");
    expect(document.querySelector("[data-tour-spotlight]")).not.toBeNull();
    expect(within(screen.getByRole("dialog")).getByText("Step 01 of 13")).toBeInTheDocument();
    expect(apiMock.updateTourState).toHaveBeenCalledWith(expect.objectContaining({ version: "1", started: true }));

    for (const title of titles.slice(1)) {
      const dialog = screen.getByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      await waitForTitle(title);
      seenPaths.push(screen.getByTestId("path").textContent ?? "");
    }

    expect(titles).toHaveLength(24);
    await waitFor(
      () => expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Finish walkthrough" })).toBeInTheDocument(),
      { timeout: 3000 },
    );
    await waitFor(() => expect(screen.getByTestId("path").textContent).toBe("/settings"), { timeout: 3000 });
    expect(within(screen.getByRole("dialog")).getByText(/You're ready to compete!/)).toBeInTheDocument();
    expect(seenPaths).toEqual(
      expect.arrayContaining(["/", "/challenges", "/challenges/42", "/events/kiut-2026/workspace", "/leaderboard", "/notifications", "/announcements", "/tickets", "/certificates", "/settings"]),
    );
    expect(seenPaths[0]).toBe("/");

    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Finish walkthrough" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.querySelector("[data-tour-overlay]")).toBeNull();
    expect(apiMock.updateTourState).toHaveBeenCalledWith(expect.objectContaining({ version: "1", completed: true }));
    expect(screen.getByTestId("tour-state").textContent).toBe("true|true|false|12");

    // The walkthrough never performs sensitive application actions.
    expect(apiMock.startChallenge).not.toHaveBeenCalled();
    expect(apiMock.submitFlag).not.toHaveBeenCalled();
    expect(apiMock.downloadAttachment).not.toHaveBeenCalled();
    expect(apiMock.downloadTicket).not.toHaveBeenCalled();
    expect(apiMock.logout).not.toHaveBeenCalled();
    expect(apiMock.checkInTicket).not.toHaveBeenCalled();
    expect(apiMock.publishAnnouncement).not.toHaveBeenCalled();
    expect(apiMock.updateAdminSettings).not.toHaveBeenCalled();
    expect(apiMock.grantAdminAccess).not.toHaveBeenCalled();
  }, 30_000);

  it("runs all 8 guest steps without exposing competitor challenge actions", async () => {
    authState.session = guestSession();
    apiMock.getTourState.mockResolvedValue(emptyServerState("GUEST"));
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="guest" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );

    const welcome = await screen.findByRole("dialog", { name: "Welcome to KIUT Cyber Competition" }, { timeout: 3000 });
    expect(within(welcome).getByText(/About 2 minutes/)).toBeInTheDocument();
    expect(within(welcome).getByText("8 steps")).toBeInTheDocument();
    fireEvent.click(within(welcome).getByRole("button", { name: "Start walkthrough" }));

    const titles = expectedTitles("guest");
    await waitForTitle("Welcome to the competition");
    expect(within(screen.getByRole("dialog")).getByText("Step 01 of 08")).toBeInTheDocument();
    const seenPaths: string[] = [screen.getByTestId("path").textContent ?? ""];
    const seenText: string[] = [screen.getByRole("dialog").textContent ?? ""];

    for (const title of titles.slice(1)) {
      const dialog = screen.getByRole("dialog");
      expect(dialog.textContent).not.toContain("Start Challenge");
      expect(dialog.textContent).not.toContain("Submit flag");
      fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      await waitForTitle(title);
      seenPaths.push(screen.getByTestId("path").textContent ?? "");
      seenText.push(screen.getByRole("dialog").textContent ?? "");
    }

    expect(titles).toHaveLength(16);
    await waitFor(() => expect(screen.getByTestId("path").textContent).toBe("/settings"));
    expect(within(screen.getByRole("dialog")).getByText(/You're all set! Enjoy KIUT Cyber Competition\./)).toBeInTheDocument();
    expect(seenPaths).toEqual(
      expect.arrayContaining(["/", "/challenges", "/leaderboard", "/notifications", "/announcements", "/certificates", "/tickets", "/settings"]),
    );
    expect(seenText.join(" ")).not.toContain("Start Challenge");
    expect(seenText.join(" ")).not.toContain("Submit flag");
    await finishCurrentTour();
    expect(apiMock.updateTourState).toHaveBeenCalledWith(expect.objectContaining({ version: "1", completed: true }));
    expect(apiMock.startChallenge).not.toHaveBeenCalled();
    expect(apiMock.submitFlag).not.toHaveBeenCalled();
    expect(apiMock.logout).not.toHaveBeenCalled();
  }, 30_000);

  it("runs all 13 administrator steps through the admin navigation and account menu", async () => {
    authState.session = adminSession();
    apiMock.getTourState.mockResolvedValue(emptyServerState("ADMIN"));
    render(
      <MemoryRouter initialEntries={["/admin"]}>
        <GuidedTourProvider active>
          <TourHarness role="admin" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );

    const welcome = await screen.findByRole("dialog", { name: "Welcome to KIUT Cyber Competition" }, { timeout: 3000 });
    expect(within(welcome).getByText(/About 4 minutes/)).toBeInTheDocument();
    expect(within(welcome).getByText("13 steps")).toBeInTheDocument();
    fireEvent.click(within(welcome).getByRole("button", { name: "Start walkthrough" }));

    const titles = expectedTitles("admin");
    await waitForTitle("Your competition control centre");
    expect(within(screen.getByRole("dialog")).getByText("Step 01 of 13")).toBeInTheDocument();
    const seenPaths: string[] = [screen.getByTestId("path").textContent ?? ""];

    for (const title of titles.slice(1)) {
      const dialog = screen.getByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Next" }));
      await waitForTitle(title);
      seenPaths.push(screen.getByTestId("path").textContent ?? "");
    }

    expect(titles).toHaveLength(32);
    await waitFor(() => expect(screen.getByTestId("path").textContent).toBe("/admin/account"));
    expect(within(screen.getByRole("dialog")).getByText(/You're ready to manage the competition\./)).toBeInTheDocument();
    expect(seenPaths).toEqual(
      expect.arrayContaining([
        "/admin",
        "/admin/users",
        "/admin/challenges",
        "/admin/scoring",
        "/admin/tickets",
        "/admin/certificates",
        "/admin/announcements",
        "/admin/universities",
        "/admin/events",
        "/admin/settings",
        "/admin/accounts",
        "/admin/audit",
        "/admin/reports",
        "/admin/account",
      ]),
    );
    await finishCurrentTour();
    expect(apiMock.updateTourState).toHaveBeenCalledWith(expect.objectContaining({ version: "1", completed: true }));
    expect(apiMock.publishAnnouncement).not.toHaveBeenCalled();
    expect(apiMock.updateAdminSettings).not.toHaveBeenCalled();
    expect(apiMock.grantAdminAccess).not.toHaveBeenCalled();
    expect(apiMock.checkInTicket).not.toHaveBeenCalled();
    expect(apiMock.logout).not.toHaveBeenCalled();
  }, 45_000);

  it("supports ArrowRight/ArrowLeft navigation, Escape and focuses the tooltip", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await startWalkthrough();
    await waitForTitle("Your competition headquarters");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("dialog")));

    fireEvent.keyDown(document, { key: "ArrowRight" });
    await waitForTitle("Navigate the competition");
    fireEvent.keyDown(document, { key: "ArrowLeft" });
    await waitForTitle("Your competition headquarters");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.querySelector("[data-tour-overlay]")).toBeNull();
    expect(apiMock.updateTourState).toHaveBeenCalledWith(expect.objectContaining({ dismissed: true, started: true }));
  });

  it("can skip with Escape and resume from the Help area without resetting account data", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );

    await startWalkthrough();
    await waitForTitle("Your competition headquarters");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(document.querySelector("[data-tour-overlay]")).toBeNull();
    expect(apiMock.updateTourState).toHaveBeenCalledWith(expect.objectContaining({ dismissed: true, started: true }));

    fireEvent.click(screen.getByRole("button", { name: "Open help test" }));
    const help = await screen.findByRole("dialog", { name: "Help & walkthrough" });
    expect(within(help).getByRole("button", { name: "Resume walkthrough" })).toBeInTheDocument();
    expect(within(help).getByRole("button", { name: "Take the platform tour again" })).toBeInTheDocument();
    expect(within(help).getByText(/does not reset your profile, settings or account/i)).toBeInTheDocument();
    fireEvent.click(within(help).getByRole("button", { name: "Resume walkthrough" }));
    await waitForTitle("Your competition headquarters");
  });

  it("replays a completed tour from Help and resets only walkthrough progress", async () => {
    apiMock.getTourState.mockResolvedValue({
      ...emptyServerState("COMPETITOR"),
      completed: true,
      started: true,
      last_step: 12,
      completed_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("tour-state").textContent).toBe("true|true|false|12"));
    await new Promise((resolve) => window.setTimeout(resolve, 300));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Open help test" }));
    const help = await screen.findByRole("dialog", { name: "Help & walkthrough" });
    expect(within(help).getByText(/You completed this walkthrough/)).toBeInTheDocument();
    expect(within(help).getByText(/does not reset your profile, settings or account/i)).toBeInTheDocument();
    fireEvent.click(within(help).getByRole("button", { name: "Take the platform tour again" }));
    await waitForTitle("Your competition headquarters");
    expect(apiMock.updateTourState).toHaveBeenCalledWith({
      version: "1",
      started: true,
      dismissed: false,
      completed: false,
      last_step: 0,
    });
    expect(apiMock.startChallenge).not.toHaveBeenCalled();
    expect(apiMock.submitFlag).not.toHaveBeenCalled();
    expect(apiMock.logout).not.toHaveBeenCalled();
  });

  it("does not show the welcome again when the tour is already dismissed", async () => {
    apiMock.getTourState.mockResolvedValue({ ...emptyServerState("COMPETITOR"), dismissed: true, started: true, last_step: 2 });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(apiMock.getTourState).toHaveBeenCalled());
    await new Promise((resolve) => window.setTimeout(resolve, 500));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector("[data-tour-overlay]")).toBeNull();
  });

  it("does not duplicate the welcome modal and waits until the dashboard target exists", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <DelayedHarness />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    const welcome = await screen.findByRole("dialog", { name: "Welcome to KIUT Cyber Competition" }, { timeout: 3000 });
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(welcome).toBeInTheDocument();
  });

  it("opens the mobile navigation drawer and uses the compact sheet on small screens", async () => {
    window.innerWidth = 390;
    window.innerHeight = 844;
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <MobileHarness />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await startWalkthrough();
    await waitForTitle("Your competition headquarters");
    expect(document.querySelector("[data-tour-overlay]")).toHaveClass("placement-sheet");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Next" }));
    await waitForTitle("Navigate the competition");
    expect(screen.getByText("Mobile drawer sidebar")).toBeInTheDocument();
    expect(document.querySelector("[data-tour-overlay]")).toHaveClass("placement-sheet");

    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText("Mobile drawer sidebar")).not.toBeInTheDocument());
  });

  it("uses reduced-motion styles when the user prefers reduced motion", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })) as unknown as typeof window.matchMedia;
    try {
      render(
        <MemoryRouter initialEntries={["/"]}>
          <GuidedTourProvider active>
            <TourHarness role="competitor" />
          </GuidedTourProvider>
        </MemoryRouter>,
      );
      await startWalkthrough();
      await waitForTitle("Your competition headquarters");
      expect(document.querySelector("[data-tour-overlay]")).toHaveClass("is-reduced-motion");
      expect((document.querySelector("[data-tour-spotlight]") as HTMLElement).style.transition).toBe("none");
    } finally {
      if (originalMatchMedia) window.matchMedia = originalMatchMedia;
      else delete (window as unknown as { matchMedia?: unknown }).matchMedia;
    }
  });

  it("skips an unavailable target gracefully without lingering dimming and continues to the next step", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" omitTargets={["competitor-sidebar"]} />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await startWalkthrough();
    await waitForTitle("Your competition headquarters");
    expect(within(screen.getByRole("dialog")).getByText("Step 01 of 13")).toBeInTheDocument();

    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Next" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(50);
    });
    // While the target is missing no empty tooltip or overlay dimming is shown.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.querySelector("[data-tour-overlay]")).toBeNull();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(8200);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(250);
    });
    vi.useRealTimers();
    await waitForTitle("Track your progress");
    expect(document.querySelector("[data-tour-overlay]")).not.toBeNull();
    expect(within(screen.getByRole("dialog")).getByText("Step 03 of 13")).toBeInTheDocument();
  });

  it("pushes a newer local fallback state to the server and never stores sensitive session fields", async () => {
    const localState = {
      completed: false,
      dismissed: true,
      started: true,
      last_step: 4,
      updated_at: "2030-01-01T00:00:00.000Z",
      completed_at: null,
    };
    window.localStorage.setItem("kiut-ctf-guided-tour:7:competitor:1", JSON.stringify(localState));
    apiMock.getTourState.mockResolvedValue({
      ...emptyServerState("COMPETITOR"),
      updated_at: "2020-01-01T00:00:00.000Z",
    });
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(apiMock.updateTourState).toHaveBeenCalledWith({
        version: "1",
        completed: false,
        dismissed: true,
        started: true,
        last_step: 4,
      }),
    );
    expect(screen.getByTestId("tour-state").textContent).toBe("false|true|true|4");
    const stored = window.localStorage.getItem("kiut-ctf-guided-tour:7:competitor:1") ?? "";
    expect(stored).toContain('"last_step":4');
    expect(stored).not.toContain("amina@example.ac.tz");
    expect(stored).not.toContain("amina");
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("uses the local fallback when the server is unavailable and reports the paused step in Help", async () => {
    window.localStorage.setItem(
      "kiut-ctf-guided-tour:7:competitor:1",
      JSON.stringify({
        completed: false,
        dismissed: true,
        started: true,
        last_step: 2,
        updated_at: "2026-01-01T00:00:00.000Z",
        completed_at: null,
      }),
    );
    apiMock.getTourState.mockRejectedValue(new Error("offline"));
    render(
      <MemoryRouter initialEntries={["/"]}>
        <GuidedTourProvider active>
          <TourHarness role="competitor" />
        </GuidedTourProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("tour-state").textContent).toBe("false|true|true|2"));
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open help test" }));
    const help = await screen.findByRole("dialog", { name: "Help & walkthrough" });
    expect(within(help).getByText(/Walkthrough paused at step 3 of 13/)).toBeInTheDocument();
    expect(within(help).getByRole("button", { name: "Resume walkthrough" })).toBeInTheDocument();
    expect(apiMock.startChallenge).not.toHaveBeenCalled();
  });
});
