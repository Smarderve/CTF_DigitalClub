import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const soundMocks = vi.hoisted(() => ({
  playNotificationSound: vi.fn(() => true),
  playLiveAnnouncementSound: vi.fn(() => true),
  unlockNotificationAudio: vi.fn(),
  notificationAudioReady: vi.fn(() => true),
  resetNotificationAudioForTests: vi.fn(),
}));

vi.mock("./notificationSound", () => soundMocks);

const apiMocks = vi.hoisted(() => ({
  getNotifications: vi.fn(),
  getNotificationSettings: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  updateNotificationSettings: vi.fn(),
}));

vi.mock("../api/client", () => ({
  api: apiMocks,
  notificationStreamUrl: () => "/api/v1/notifications/stream/",
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    session: {
      user: {
        id: 2,
        username: "observer",
        email: "observer@example.ac.tz",
        full_name: "Observer",
        display_name: "observer",
        account_category: "COMPETITOR",
        account_status: "ACTIVE",
        avatar_url: null,
      },
      is_administrator: false,
      permissions: [],
      university: null,
    },
    logout: vi.fn(async () => {}),
  }),
}));

import AppShell from "../components/AppShell";
import { NotificationProvider, useNotifications } from "./NotificationContext";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  url: string;
  withCredentials: boolean;
  listeners = new Map<string, Set<EventListener>>();
  closed = false;
  constructor(url: string, options?: { withCredentials?: boolean }) {
    this.url = url;
    this.withCredentials = Boolean(options?.withCredentials);
    FakeEventSource.instances.push(this);
  }
  addEventListener(type: string, listener: EventListener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: EventListener) {
    this.listeners.get(type)?.delete(listener);
  }
  emitLive(payload: unknown) {
    const event = new MessageEvent("live-announcement", { data: JSON.stringify(payload) });
    this.listeners.get("live-announcement")?.forEach((listener) => listener(event));
  }
  close() {
    this.closed = true;
  }
}

function settings(overrides: Record<string, unknown> = {}) {
  return {
    sound_enabled: true,
    in_app_enabled: true,
    disabled_categories: [],
    optional_categories: ["ANNOUNCEMENT", "CERTIFICATES", "CHALLENGES", "LEADERBOARD", "PROGRESSION"],
    essential_categories: ["ACCOUNT", "COMPETITION", "SECURITY"],
    updated_at: "2026-12-29T10:00:00Z",
    ...overrides,
  };
}

function liveItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 101,
    kind: "FIRST_BLOOD",
    category: "CHALLENGES",
    title: "First Blood!",
    message: "🔥 FIRST BLOOD! alpha just conquered Live Warmup!",
    action_url: "/challenges/5",
    destination: "/challenges/5",
    sender: null,
    published_at: "2026-12-29T10:05:00Z",
    announcement_id: null,
    data: {
      live_activity: true,
      event_type: "FIRST_BLOOD",
      username: "alpha",
      challenge_id: 5,
      challenge_title: "Live Warmup",
      solve_id: 11,
      action_url: "/challenges/5",
    },
    event: { id: 1, name: "KIUT Cyber Competition", slug: "kiut-cyber" },
    read: false,
    read_at: null,
    created_at: "2026-12-29T10:05:00Z",
    ...overrides,
  };
}

function LiveHarness() {
  const { refresh, items } = useNotifications();
  return (
    <AppShell>
      <button type="button" onClick={() => void refresh()}>
        Refresh for test
      </button>
      <span data-testid="history-count">{items.length}</span>
    </AppShell>
  );
}

function renderLive() {
  render(
    <MemoryRouter initialEntries={["/"]}>
      <NotificationProvider>
        <LiveHarness />
      </NotificationProvider>
    </MemoryRouter>,
  );
}

async function waitForStream() {
  await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(0));
  await waitFor(() => expect(apiMocks.getNotifications).toHaveBeenCalled());
  return FakeEventSource.instances[FakeEventSource.instances.length - 1];
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);
  apiMocks.getNotifications.mockReset().mockResolvedValue({ results: [], count: 0, unread_count: 0 });
  apiMocks.getNotificationSettings.mockReset().mockResolvedValue(settings());
  apiMocks.markNotificationRead.mockReset();
  apiMocks.markAllNotificationsRead.mockReset();
  apiMocks.updateNotificationSettings.mockReset().mockResolvedValue(settings({ sound_enabled: false }));
  soundMocks.playNotificationSound.mockClear();
  soundMocks.playLiveAnnouncementSound.mockClear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("live challenge announcements", () => {
  it("shows First Blood for about one second, plays its sound once, keeps history and ignores duplicates", async () => {
    renderLive();
    const stream = await waitForStream();
    expect(stream.url).toBe("/api/v1/notifications/stream/");
    expect(stream.withCredentials).toBe(true);

    const item = liveItem();
    stream.emitLive(item);
    stream.emitLive(item);

    const toast = await screen.findByText("🔥 FIRST BLOOD! alpha just conquered Live Warmup!");
    expect(toast.closest(".ctf-live-announcement")).toHaveAttribute("data-event-type", "FIRST_BLOOD");
    expect(soundMocks.playLiveAnnouncementSound).toHaveBeenCalledTimes(1);
    expect(soundMocks.playLiveAnnouncementSound).toHaveBeenCalledWith("FIRST_BLOOD");
    expect(screen.getByTestId("history-count")).toHaveTextContent("1");

    const started = Date.now();
    await waitFor(() => expect(document.querySelector(".ctf-live-announcement")).not.toBeInTheDocument(), {
      timeout: 2200,
      interval: 40,
    });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(700);
    expect(elapsed).toBeLessThan(2300);
    // The temporary toast is gone, but the notification stays in history and unread.
    expect(screen.getByTestId("history-count")).toHaveTextContent("1");
    expect(document.querySelector(".ctf-notification-badge")?.textContent).toBe("1");
    expect(apiMocks.markNotificationRead).not.toHaveBeenCalled();
  });

  it("queues close events so they do not overlap and uses the normal solve tone", async () => {
    renderLive();
    const stream = await waitForStream();

    stream.emitLive(liveItem({ id: 201, message: "🔥 FIRST BLOOD! alpha just conquered Live Warmup!", data: { live_activity: true, event_type: "FIRST_BLOOD" } }));
    stream.emitLive(
      liveItem({
        id: 202,
        kind: "CHALLENGE_SOLVED",
        title: "Challenge solved",
        message: "beta just solved Live Warmup!",
        data: { live_activity: true, event_type: "SOLVE" },
      }),
    );

    expect(await screen.findByText("🔥 FIRST BLOOD! alpha just conquered Live Warmup!")).toBeInTheDocument();
    expect(document.querySelectorAll(".ctf-live-announcement")).toHaveLength(1);
    expect(screen.queryByText("beta just solved Live Warmup!")).not.toBeInTheDocument();
    expect(soundMocks.playLiveAnnouncementSound).toHaveBeenCalledTimes(1);
    expect(soundMocks.playLiveAnnouncementSound).toHaveBeenLastCalledWith("FIRST_BLOOD");

    await waitFor(() => expect(screen.getByText("beta just solved Live Warmup!")).toBeInTheDocument(), {
      timeout: 2400,
      interval: 40,
    });
    expect(document.querySelectorAll(".ctf-live-announcement")).toHaveLength(1);
    expect(soundMocks.playLiveAnnouncementSound).toHaveBeenCalledTimes(2);
    expect(soundMocks.playLiveAnnouncementSound).toHaveBeenLastCalledWith("SOLVE");
    expect(screen.getByTestId("history-count")).toHaveTextContent("2");
  });

  it("keeps showing announcements without audio when sound is disabled", async () => {
    apiMocks.getNotificationSettings.mockResolvedValue(settings({ sound_enabled: false }));
    renderLive();
    const stream = await waitForStream();

    stream.emitLive(liveItem({ id: 301, message: "gamma just solved Live Warmup!" }));

    expect(await screen.findByText("gamma just solved Live Warmup!")).toBeInTheDocument();
    expect(soundMocks.playLiveAnnouncementSound).not.toHaveBeenCalled();
    expect(soundMocks.playNotificationSound).not.toHaveBeenCalled();
  });

  it("provides a persisted sound toggle in the dashboard top bar", async () => {
    renderLive();
    await waitForStream();

    const toggle = await screen.findByRole("button", { name: "Mute live announcement sounds" });
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(toggle);
    await waitFor(() => expect(apiMocks.updateNotificationSettings).toHaveBeenCalledWith({ sound_enabled: false }));
    const offToggle = await screen.findByRole("button", { name: "Enable live announcement sounds" });
    expect(offToggle).toHaveAttribute("aria-pressed", "false");
  });
});
