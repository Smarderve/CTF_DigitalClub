import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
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
  getNotificationCount: vi.fn(),
  getNotificationSettings: vi.fn(),
  markNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  updateNotificationSettings: vi.fn(),
}));

vi.mock("../api/client", () => {
  class ApiError extends Error {
    status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  }
  return {
    api: apiMocks,
    ApiError,
    notificationStreamUrl: (lastEventId?: number | null) =>
      typeof lastEventId === "number" && lastEventId > 0
        ? `/api/v1/notifications/stream/?last_event_id=${lastEventId}`
        : "/api/v1/notifications/stream/",
  };
});

const authState = vi.hoisted(() => ({
  session: {
    user: {
      id: 2,
      username: "alpha",
      email: "alpha@example.ac.tz",
      full_name: "Alpha Participant",
      display_name: "alpha",
      account_category: "COMPETITOR",
      account_status: "ACTIVE",
      avatar_url: null,
    },
    is_administrator: false,
    permissions: [],
    university: null,
  } as null | Record<string, unknown>,
  logout: vi.fn(async () => {}),
}));

function makeSession(userId: number, username: string) {
  return {
    user: {
      id: userId,
      username,
      email: `${username}@example.ac.tz`,
      full_name: `${username} Participant`,
      display_name: username,
      account_category: "COMPETITOR",
      account_status: "ACTIVE",
      avatar_url: null,
    },
    is_administrator: false,
    permissions: [],
    university: null,
  };
}

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ session: authState.session, logout: authState.logout }),
}));

import NotificationsPage from "../pages/NotificationsPage";
import { NotificationProvider, useNotifications } from "./NotificationContext";

class FakeEventSource {
  static instances: FakeEventSource[] = [];
  url: string;
  withCredentials: boolean;
  listeners = new Map<string, Set<EventListener>>();
  closed = false;
  readyState = 0;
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
  emitRaw(type: string, data: unknown) {
    const event = new MessageEvent(type, {
      data: typeof data === "string" ? data : JSON.stringify(data),
    });
    this.listeners.get(type)?.forEach((listener) => listener(event));
  }
  emitCreated(item: Record<string, unknown>, unreadCount?: number) {
    this.emitRaw("notification.created", { notification: item, unread_count: unreadCount });
  }
  emitReady(lastEventId = 0) {
    this.readyState = 1;
    this.emitRaw("connection.ready", { last_event_id: lastEventId });
  }
  fail() {
    this.readyState = 2;
    const event = new Event("error");
    this.listeners.get("error")?.forEach((listener) => listener(event));
  }
  close() {
    this.closed = true;
    this.readyState = 2;
  }
}

function defaultSettings(overrides: Record<string, unknown> = {}) {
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

function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    kind: "CHALLENGES",
    category: "CHALLENGES",
    title: "New Challenges Uploaded",
    message: "New challenges are available.",
    action_url: "/challenges",
    destination: "/challenges",
    sender: null,
    published_at: "2026-12-29T10:05:00Z",
    announcement_id: 7,
    data: {},
    event: { id: 1, name: "KIUT Cyber Competition", slug: "kiut-cyber" },
    read: false,
    read_at: null,
    created_at: "2026-12-29T10:05:00Z",
    ...overrides,
  };
}

function Harness() {
  const navigate = useNavigate();
  const { items, unreadCount } = useNotifications();
  return (
    <div>
      <button type="button" onClick={() => navigate("/notifications")}>Go to notifications</button>
      <span data-testid="items-count">{items.length}</span>
      <span data-testid="unread-count">{unreadCount}</span>
      <div data-testid="titles">{items.map((item) => item.title).join("|")}</div>
    </div>
  );
}

function renderProvider(initialEntry = "/home") {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <NotificationProvider>
        <Routes>
          <Route path="/home" element={<Harness />} />
          <Route path="/notifications" element={<NotificationsPage />} />
        </Routes>
      </NotificationProvider>
    </MemoryRouter>,
  );
}

async function waitForStream(index = 0) {
  await waitFor(() => expect(FakeEventSource.instances.length).toBeGreaterThan(index), {
    timeout: index > 0 ? 3000 : 1000,
  });
  return FakeEventSource.instances[index];
}

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal("EventSource", FakeEventSource as unknown as typeof EventSource);
  authState.session = makeSession(2, "alpha");
  authState.logout = vi.fn(async () => {});
  apiMocks.getNotifications.mockReset().mockResolvedValue({ results: [], count: 0, unread_count: 0 });
  apiMocks.getNotificationCount.mockReset().mockResolvedValue({ unread_count: 0 });
  apiMocks.getNotificationSettings.mockReset().mockResolvedValue(defaultSettings());
  apiMocks.markNotificationRead.mockReset();
  apiMocks.markAllNotificationsRead.mockReset();
  apiMocks.updateNotificationSettings.mockReset().mockResolvedValue(defaultSettings());
  soundMocks.playNotificationSound.mockClear();
  soundMocks.playLiveAnnouncementSound.mockClear();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("unified notification subscription", () => {
  it("opens one session-scoped stream after boot, uses the history cursor, and never polls or refetches on navigation", async () => {
    const item = notification();
    apiMocks.getNotifications.mockResolvedValue({ results: [item], count: 1, unread_count: 1 });
    renderProvider();

    const stream = await waitForStream();
    await waitFor(() => expect(screen.getByTestId("items-count")).toHaveTextContent("1"));
    expect(stream.url).toBe("/api/v1/notifications/stream/?last_event_id=41");
    expect(stream.withCredentials).toBe(true);
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(1);
    expect(apiMocks.getNotificationCount).not.toHaveBeenCalled();
    stream.emitReady(41);

    fireEvent.click(screen.getByRole("button", { name: "Go to notifications" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: /Notifications/i })).toBeInTheDocument());
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(1);
    expect(apiMocks.getNotificationCount).not.toHaveBeenCalled();
  });

  it("handles notification.created, updates unread counts, deduplicates events, and applies read/count updates", async () => {
    renderProvider();
    const stream = await waitForStream();
    stream.emitReady();

    const fresh = notification({ id: 50, title: "Live notice" });
    stream.emitCreated(fresh, 1);
    await waitFor(() => expect(screen.getByTestId("titles")).toHaveTextContent("Live notice"));
    expect(screen.getByTestId("unread-count")).toHaveTextContent("1");
    expect(document.querySelector(".ctf-notification-toast")).not.toBeNull();
    expect(soundMocks.playNotificationSound).toHaveBeenCalledTimes(1);

    stream.emitCreated(fresh, 1);
    await waitFor(() => expect(screen.getByTestId("items-count")).toHaveTextContent("1"));
    expect(screen.getByTestId("unread-count")).toHaveTextContent("1");
    expect(soundMocks.playNotificationSound).toHaveBeenCalledTimes(1);

    stream.emitRaw("notification.read", {
      notification_id: 50,
      notification: { ...fresh, read: true, read_at: "2026-12-29T10:06:00Z" },
      unread_count: 0,
    });
    await waitFor(() => expect(screen.getByTestId("unread-count")).toHaveTextContent("0"));

    stream.emitRaw("notification.count_updated", { unread_count: 3 });
    await waitFor(() => expect(screen.getByTestId("unread-count")).toHaveTextContent("3"));
  });

  it("does not show a popup when in-app popups are disabled but keeps history and unread count", async () => {
    apiMocks.getNotificationSettings.mockResolvedValue(defaultSettings({ in_app_enabled: false }));
    renderProvider();
    const stream = await waitForStream();
    stream.emitReady();
    stream.emitCreated(notification({ id: 60, title: "Quiet notice" }), 1);

    await waitFor(() => expect(screen.getByTestId("items-count")).toHaveTextContent("1"));
    expect(screen.getByTestId("unread-count")).toHaveTextContent("1");
    expect(document.querySelector(".ctf-notification-toast")).toBeNull();
    expect(soundMocks.playNotificationSound).not.toHaveBeenCalled();
  });

  it("reconnects with Last-Event-ID after interruption without refetching full history", async () => {
    const initial = notification({ id: 41 });
    apiMocks.getNotifications.mockResolvedValue({ results: [initial], count: 1, unread_count: 1 });
    renderProvider();
    const first = await waitForStream();
    first.emitReady(41);

    const started = Date.now();
    first.fail();
    const second = await waitForStream(1);
    expect(Date.now() - started).toBeGreaterThanOrEqual(900);
    expect(first.closed).toBe(true);
    expect(second.url).toBe("/api/v1/notifications/stream/?last_event_id=41");
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(1);

    second.emitReady(41);
    second.emitCreated(notification({ id: 42, title: "After reconnect" }), 2);
    await waitFor(() => expect(screen.getByTestId("titles")).toHaveTextContent("After reconnect"));
    expect(screen.getByTestId("items-count")).toHaveTextContent("2");
    expect(screen.getByTestId("unread-count")).toHaveTextContent("2");
  });

  it("closes the stream on logout and recreates it when the authenticated account changes", async () => {
    apiMocks.getNotifications.mockResolvedValue({ results: [], count: 0, unread_count: 0 });
    const view = renderProvider();
    const first = await waitForStream();
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(1);

    authState.session = makeSession(3, "beta");
    view.rerender(
      <MemoryRouter initialEntries={["/home"]}>
        <NotificationProvider>
          <Routes>
            <Route path="/home" element={<Harness />} />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>,
    );
    const second = await waitForStream(1);
    expect(first.closed).toBe(true);
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(2);
    expect(second).not.toBe(first);

    authState.session = null;
    view.rerender(
      <MemoryRouter initialEntries={["/home"]}>
        <NotificationProvider>
          <Routes>
            <Route path="/home" element={<Harness />} />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>,
    );
    await waitFor(() => expect(second.closed).toBe(true));
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(screen.getByTestId("unread-count")).toHaveTextContent("0");
  });

  it("uses controlled count-based HTTP fallback when SSE is unavailable and refetches only when unread count changes", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", undefined);
    apiMocks.getNotifications
      .mockResolvedValueOnce({ results: [], count: 0, unread_count: 0 })
      .mockResolvedValue({ results: [notification({ id: 77, title: "Fallback notice" })], count: 1, unread_count: 1 });
    apiMocks.getNotificationCount.mockResolvedValue({ unread_count: 1 });

    renderProvider();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(1);
    expect(apiMocks.getNotificationCount).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(40000);
    });
    expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(1);
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("titles")).toHaveTextContent("Fallback notice");
    expect(screen.getByTestId("unread-count")).toHaveTextContent("1");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(40000);
    });
    expect(apiMocks.getNotificationCount).toHaveBeenCalledTimes(2);
    expect(apiMocks.getNotifications).toHaveBeenCalledTimes(2);
  });

  it("stops and signs out when the server reports an expired session", async () => {
    renderProvider();
    const stream = await waitForStream();
    stream.emitReady();
    stream.emitRaw("connection.error", { code: "SESSION_EXPIRED" });

    await waitFor(() => expect(authState.logout).toHaveBeenCalledTimes(1));
    expect(stream.closed).toBe(true);
    await new Promise((resolve) => window.setTimeout(resolve, 1200));
    expect(FakeEventSource.instances).toHaveLength(1);
  });
});
