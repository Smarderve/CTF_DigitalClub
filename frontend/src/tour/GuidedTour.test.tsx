import { describe, expect, it } from "vitest";
import { computeTooltipPlacement, type TourRect } from "./placement";
import { guestTour } from "./guestTour";
import { adminTour } from "./adminTour";
import { competitorTour } from "./competitorTour";
import { nextTourState, isNewerTourState, fromTourResponse } from "./tourState";
import { trapFocus } from "./dom";
import { accountCategoryTourRole, emptyTourState, normalizeSegments } from "./types";

const target: TourRect = { top: 200, left: 200, width: 300, height: 120 };

describe("guided tour placement", () => {
  it("prefers the right side when there is room and stays inside the viewport", () => {
    const placement = computeTooltipPlacement(target, { width: 1440, height: 900 }, { width: 360, height: 240 }, { mobile: false });
    expect(placement.placement).toBe("right");
    expect(placement.left).toBe(516);
    expect(placement.top).toBeGreaterThanOrEqual(12);
    expect(placement.left + placement.width).toBeLessThanOrEqual(1428);
    expect(placement.top + Math.min(240, placement.maxHeight ?? 240)).toBeLessThanOrEqual(888);
  });

  it("switches to the left side near the right edge", () => {
    const placement = computeTooltipPlacement(
      { top: 160, left: 1100, width: 280, height: 80 },
      { width: 1440, height: 900 },
      { width: 360, height: 240 },
      { mobile: false },
    );
    expect(placement.placement).toBe("left");
    expect(placement.left + placement.width).toBeLessThanOrEqual(1440 - 12);
    expect(placement.left).toBeGreaterThanOrEqual(12);
  });

  it("places topbar tooltips below and bottom-sidebar tooltips above", () => {
    const below = computeTooltipPlacement(
      { top: 10, left: 520, width: 180, height: 40 },
      { width: 1440, height: 900 },
      { width: 360, height: 220 },
      { mobile: false },
    );
    expect(below.placement).toBe("bottom");
    expect(below.top).toBeGreaterThanOrEqual(50);

    const above = computeTooltipPlacement(
      { top: 830, left: 16, width: 200, height: 42 },
      { width: 1440, height: 900 },
      { width: 360, height: 220 },
      { mobile: false },
    );
    expect(above.placement).toBe("top");
    expect(above.top + Math.min(220, above.maxHeight ?? 220)).toBeLessThanOrEqual(830);

    const sidebarLink = computeTooltipPlacement(
      { top: 80, left: 16, width: 200, height: 44 },
      { width: 1440, height: 900 },
      { width: 360, height: 220 },
      { mobile: false },
    );
    expect(sidebarLink.placement).toBe("right");
    expect(sidebarLink.left).toBe(232);
  });

  it("uses a compact bottom sheet on mobile", () => {
    const placement = computeTooltipPlacement(target, { width: 390, height: 844 }, { width: 340, height: 300 }, { mobile: true });
    expect(placement.placement).toBe("sheet");
    expect(placement.left).toBe(12);
    expect(placement.width).toBe(366);
    expect(placement.top + Math.min(300, placement.maxHeight ?? 300)).toBeLessThanOrEqual(832);
  });

  it("never extends outside the viewport for edge targets", () => {
    const corners: TourRect[] = [
      { top: 0, left: 0, width: 100, height: 60 },
      { top: 0, left: 1340, width: 100, height: 60 },
      { top: 840, left: 0, width: 100, height: 60 },
      { top: 840, left: 1340, width: 100, height: 60 },
      { top: 250, left: 500, width: 500, height: 400 },
    ];
    for (const rect of corners) {
      const p = computeTooltipPlacement(rect, { width: 1440, height: 900 }, { width: 360, height: 260 }, { mobile: false });
      expect(p.left).toBeGreaterThanOrEqual(12);
      expect(p.top).toBeGreaterThanOrEqual(12);
      expect(p.left + p.width).toBeLessThanOrEqual(1440 - 12);
      expect(p.top + Math.min(260, p.maxHeight ?? 260)).toBeLessThanOrEqual(900 - 12);
    }
  });
});

describe("tour definitions", () => {
  it("has the approved step counts and final messages", () => {
    expect(competitorTour.steps).toHaveLength(13);
    expect(guestTour.steps).toHaveLength(8);
    expect(adminTour.steps).toHaveLength(13);
    expect(competitorTour.steps.at(-1)?.finish?.title).toBe("You're ready to compete!");
    expect(guestTour.steps.at(-1)?.finish?.title).toBe("You're all set! Enjoy KIUT Cyber Competition.");
    expect(adminTour.steps.at(-1)?.finish?.title).toBe("You're ready to manage the competition.");
  });

  it("keeps role-specific content separate and has unique step ids", () => {
    for (const tour of [competitorTour, guestTour, adminTour]) {
      const ids = tour.steps.map((step) => step.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const step of tour.steps) {
        for (const segment of normalizeSegments(step)) {
          expect(segment.target.length).toBeGreaterThan(0);
        }
      }
    }
    const guestText = JSON.stringify(guestTour);
    expect(guestText).not.toContain("Start Challenge");
    expect(guestText).not.toContain("Submit flag");
    expect(JSON.stringify(adminTour)).not.toContain("You're ready to compete!");
  });

  it("selects only one role from the session", () => {
    expect(accountCategoryTourRole(null)).toBeNull();
    expect(accountCategoryTourRole({ is_administrator: true, user: { account_category: "ADMINISTRATOR" } })).toBe("admin");
    expect(accountCategoryTourRole({ is_administrator: false, user: { account_category: "GUEST" } })).toBe("guest");
    expect(accountCategoryTourRole({ is_administrator: false, user: { account_category: "COMPETITOR" } })).toBe("competitor");
  });

  it("covers all role destinations with real, well-formed targets and routes", () => {
    const targets = {
      competitor: [
        "competitor-dashboard-hero",
        "competitor-sidebar",
        "competitor-sidebar-challenges",
        "competitor-sidebar-leaderboard",
        "competitor-sidebar-tickets",
        "competitor-sidebar-certificates",
        "competitor-sidebar-settings",
        "competitor-dashboard-progression",
        "competitor-dashboard-performance",
        "competitor-challenge-filters",
        "competitor-challenge-detail",
        "competitor-challenge-workflow",
        "competitor-challenge-start",
        "competitor-flag-input",
        "competitor-workspace",
        "competitor-leaderboard",
        "competitor-topbar-sound",
        "competitor-topbar-notifications",
        "competitor-notification-center",
        "competitor-announcements",
        "competitor-ticket",
        "competitor-certificates",
        "competitor-settings",
        "competitor-account-menu",
      ],
      guest: [
        "guest-dashboard-hero",
        "guest-dashboard-overview",
        "guest-sidebar-challenges",
        "guest-sidebar-leaderboard",
        "guest-sidebar-tickets",
        "guest-sidebar-settings",
        "guest-challenge-metadata",
        "guest-leaderboard",
        "guest-topbar-sound",
        "guest-topbar-notifications",
        "guest-notification-center",
        "guest-ticket",
        "guest-announcements",
        "guest-certificates",
        "guest-settings",
        "guest-account-menu",
      ],
      admin: [
        "admin-dashboard",
        "admin-sidebar",
        "admin-dashboard-status",
        "admin-dashboard-metrics",
        "admin-sidebar-participants",
        "admin-participants",
        "admin-sidebar-challenges",
        "admin-challenges",
        "admin-sidebar-scoring",
        "admin-scoring",
        "admin-sidebar-tickets",
        "admin-tickets",
        "admin-sidebar-certificates",
        "admin-certificates",
        "admin-sidebar-announcements",
        "admin-announcements",
        "admin-sidebar-universities",
        "admin-universities",
        "admin-sidebar-events",
        "admin-events",
        "admin-sidebar-settings",
        "admin-settings",
        "admin-sidebar-accounts",
        "admin-accounts",
        "admin-sidebar-audit",
        "admin-audit",
        "admin-sidebar-reports",
        "admin-reports",
        "admin-sidebar-account",
        "admin-account-settings",
        "admin-sidebar-logout",
        "admin-account-menu",
      ],
    };
    for (const tour of [competitorTour, guestTour, adminTour]) {
      const usedTargets = new Set<string>();
      for (const step of tour.steps) {
        for (const segment of normalizeSegments(step)) {
          expect(segment.target).toMatch(/^[a-z0-9-]+$/);
          usedTargets.add(segment.target);
        }
      }
      for (const expected of targets[tour.role]) {
        expect(usedTargets.has(expected)).toBe(true);
      }
    }
  });

  it("propagates step-level route and UI flags to segments", () => {
    const step = {
      id: "demo",
      title: "Demo",
      body: "Demo body",
      route: "/settings",
      openMobileNav: true,
      openAdminSettings: true,
      segments: [{ target: "first" }, { target: "second", openMobileNav: false }],
    };
    const segments = normalizeSegments(step);
    expect(segments[0]).toMatchObject({
      target: "first",
      route: "/settings",
      openMobileNav: true,
      openAdminSettings: true,
    });
    expect(segments[1]).toMatchObject({ target: "second", route: "/settings", openMobileNav: false });
  });
});

describe("tour focus handling", () => {
  it("traps Tab inside the active tour surface", () => {
    const container = document.createElement("div");
    const first = document.createElement("button");
    const second = document.createElement("button");
    container.append(first, second);
    document.body.append(container);
    Object.defineProperty(first, "offsetParent", { configurable: true, value: container });
    Object.defineProperty(second, "offsetParent", { configurable: true, value: container });
    second.focus();
    const event = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    trapFocus(event, container);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(first);
    container.remove();
  });
});

describe("tour state helpers", () => {
  it("keeps completion, dismissal and step data consistent", () => {
    const started = nextTourState(emptyTourState(), { started: true, last_step: 3 }, "2026-01-01T00:00:00.000Z");
    expect(started.last_step).toBe(3);
    const dismissed = nextTourState(started, { dismissed: true }, "2026-01-01T00:01:00.000Z");
    expect(dismissed.dismissed).toBe(true);
    const completed = nextTourState(dismissed, { completed: true }, "2026-01-01T00:02:00.000Z");
    expect(completed.completed).toBe(true);
    expect(completed.dismissed).toBe(false);
    expect(completed.completed_at).toBe("2026-01-01T00:02:00.000Z");
    const restarted = nextTourState(completed, { completed: false, last_step: 0 }, "2026-01-01T00:03:00.000Z");
    expect(restarted.completed_at).toBeNull();
    expect(isNewerTourState(restarted, completed)).toBe(true);
    expect(isNewerTourState(completed, restarted)).toBe(false);
  });

  it("normalizes the server payload", () => {
    const state = fromTourResponse({
      role: "COMPETITOR",
      version: "1",
      completed: true,
      dismissed: false,
      started: true,
      last_step: 12,
      updated_at: "2026-01-01T00:00:00Z",
      completed_at: "2026-01-01T00:00:00Z",
    });
    expect(state.completed).toBe(true);
    expect(state.last_step).toBe(12);
  });
});
