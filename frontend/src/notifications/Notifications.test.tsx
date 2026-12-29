import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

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

vi.mock("../api/client", () => ({ api: apiMocks, notificationStreamUrl: () => "/api/v1/notifications/stream/" }));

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
  },
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ session: authState.session, logout: vi.fn(async () => {}) }),
}));

import AppShell from "../components/AppShell";
import NotificationsPage from "../pages/NotificationsPage";
import { NotificationProvider, useNotifications } from "./NotificationContext";

function defaultSettings(overrides: Record<string, unknown> = {}) {
  return {
    sound_enabled: true,
    in_app_enabled: true,
    disabled_categories: [],
    optional_categories: ["ANNOUNCEMENT", "CERTIFICATES", "CHALLENGES", "LEADERBOARD"],
    essential_categories: ["ACCOUNT", "COMPETITION", "SECURITY"],
    updated_at: "2026-12-28T10:00:00Z",
    ...overrides,
  };
}

function notification(overrides: Record<string, unknown> = {}) {
  return {
    id: 41,
    kind: "CHALLENGES",
    category: "CHALLENGES",
    title: "New Challenges Uploaded",
    message: "New cybersecurity challenges have been added. Visit the Challenges section to explore the new exercises.",
    action_url: "/challenges",
    destination: "/challenges",
    sender: null,
    published_at: "2026-12-28T10:05:00Z",
    announcement_id: 7,
    data: {},
    event: { id: 1, name: "KIUT Cyber Competition", slug: "kiut-cyber" },
    read: false,
    read_at: null,
    created_at: "2026-12-28T10:05:00Z",
    ...overrides,
  };
}

function RefreshHarness() {
  const { refresh } = useNotifications();
  return (
    <AppShell>
      <button type="button" onClick={() => void refresh()}>
        Refresh for test
      </button>
      <div>Dashboard content</div>
    </AppShell>
  );
}

beforeEach(() => {
  apiMocks.getNotifications.mockReset();
  apiMocks.getNotificationSettings.mockReset();
  apiMocks.markNotificationRead.mockReset();
  apiMocks.markAllNotificationsRead.mockReset();
  apiMocks.updateNotificationSettings.mockReset();
  soundMocks.playNotificationSound.mockClear();
  apiMocks.getNotificationSettings.mockResolvedValue(defaultSettings());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("notification delivery, popups, badge and sound", () => {
  it("shows 99+ badge when unread count is above 99 and respects disabled sound", async () => {
    apiMocks.getNotificationSettings.mockResolvedValue(defaultSettings({ sound_enabled: false }));
    apiMocks.getNotifications
      .mockResolvedValueOnce({ results: [], count: 0, unread_count: 105 })
      .mockResolvedValue({ results: [notification()], count: 1, unread_count: 106 });

    render(
      <MemoryRouter>
        <NotificationProvider>
          <RefreshHarness />
        </NotificationProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("99+")).toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Notifications" })).toHaveAttribute("href", "/notifications");

    fireEvent.click(screen.getByRole("button", { name: "Refresh for test" }));
    await waitFor(() => expect(screen.getByText("New Challenges Uploaded")).toBeInTheDocument());
    expect(soundMocks.playNotificationSound).not.toHaveBeenCalled();
  });

  it("plays sound once, dismisses the popup after about two seconds without marking read, and avoids duplicates", async () => {
    const item = notification();
    apiMocks.getNotifications
      .mockResolvedValueOnce({ results: [], count: 0, unread_count: 0 })
      .mockResolvedValue({ results: [item], count: 1, unread_count: 1 });

    render(
      <MemoryRouter>
        <NotificationProvider>
          <RefreshHarness />
        </NotificationProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh for test" })).toBeInTheDocument());
    const started = Date.now();
    fireEvent.click(screen.getByRole("button", { name: "Refresh for test" }));
    await waitFor(() => expect(screen.getByText("New Challenges Uploaded", { selector: "strong" })).toBeInTheDocument());
    expect(soundMocks.playNotificationSound).toHaveBeenCalledTimes(1);
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(apiMocks.markNotificationRead).not.toHaveBeenCalled();

    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument(), { timeout: 3000, interval: 50 });
    const elapsed = Date.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(1800);
    expect(elapsed).toBeLessThan(3200);

    // The notification remains unread after popup auto-dismiss and the same item never triggers a second popup or sound.
    fireEvent.click(screen.getByRole("button", { name: "Refresh for test" }));
    await waitFor(() => expect(screen.getByText("1")).toBeInTheDocument());
    expect(soundMocks.playNotificationSound).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(apiMocks.markNotificationRead).not.toHaveBeenCalled();
  });

  it("opens the notification centre and full notification when the popup is clicked", async () => {
    const item = notification();
    const readItem = notification({ read: true, read_at: "2026-12-28T10:06:00Z" });
    apiMocks.getNotifications
      .mockResolvedValueOnce({ results: [], count: 0, unread_count: 0 })
      .mockResolvedValue({ results: [item], count: 1, unread_count: 1 });
    apiMocks.markNotificationRead.mockResolvedValue({ ...readItem, unread_count: 0 });

    render(
      <MemoryRouter initialEntries={["/home"]}>
        <NotificationProvider>
          <Routes>
            <Route path="/home" element={<RefreshHarness />} />
            <Route path="/notifications" element={<NotificationsPage />} />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByRole("button", { name: "Refresh for test" })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "Refresh for test" }));
    const popupButton = await screen.findByRole("button", { name: /New Challenges Uploaded/ });
    fireEvent.click(popupButton);

    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 2, name: "New Challenges Uploaded" })).toBeInTheDocument(),
    );
    expect(screen.getByText(/Visit the Challenges section/, { selector: ".ctf-notif-detail-body p" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/challenges");
    await waitFor(() => expect(apiMocks.markNotificationRead).toHaveBeenCalledWith(41));
  });

  it("filters unread and read notifications and marks all as read", async () => {
    const unread = notification({ id: 1, title: "Unread Alpha" });
    const read = notification({ id: 2, title: "Read Beta", read: true, read_at: "2026-12-28T09:00:00Z" });
    apiMocks.getNotifications.mockResolvedValue({ results: [unread, read], count: 2, unread_count: 1 });
    apiMocks.markAllNotificationsRead.mockResolvedValue({ updated: 1, unread_count: 0 });

    render(
      <MemoryRouter initialEntries={["/notifications"]}>
        <NotificationProvider>
          <Routes>
            <Route path="/notifications" element={<NotificationsPage />} />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("Unread Alpha")).toBeInTheDocument());
    expect(screen.getByText("Read Beta")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Unread" }));
    expect(screen.getByText("Unread Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Read Beta")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Read" }));
    expect(screen.getByText("Read Beta")).toBeInTheDocument();
    expect(screen.queryByText("Unread Alpha")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(apiMocks.markAllNotificationsRead).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByText("0 unread notifications")).toBeInTheDocument());
  });
});
