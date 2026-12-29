import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Icon } from "@iconify/react";
import bellIcon from "@iconify-icons/lucide/bell";
import flagIcon from "@iconify-icons/lucide/flag";
import flameIcon from "@iconify-icons/lucide/flame";
import trophyIcon from "@iconify-icons/lucide/trophy";
import awardIcon from "@iconify-icons/lucide/award";
import userRoundIcon from "@iconify-icons/lucide/user-round";
import settingsIcon from "@iconify-icons/lucide/settings";
import xIcon from "@iconify-icons/lucide/x";
import { useLocation, useNavigate } from "react-router-dom";
import { api, notificationStreamUrl } from "../api/client";
import type { NotificationItem, NotificationSettings } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import {
  playLiveAnnouncementSound,
  playNotificationSound,
  unlockNotificationAudio,
  type LiveAnnouncementTone,
} from "./notificationSound";

const POLL_INTERVAL_MS = 5000;
const TOAST_DURATION_MS = 2000;
const LIVE_TOAST_DURATION_MS = 1000;
const MAX_TOASTS = 3;

const DEFAULT_SETTINGS: NotificationSettings = {
  sound_enabled: true,
  in_app_enabled: true,
  disabled_categories: [],
  optional_categories: ["ANNOUNCEMENT", "CERTIFICATES", "CHALLENGES", "LEADERBOARD", "PROGRESSION"],
  essential_categories: ["ACCOUNT", "COMPETITION", "SECURITY"],
  updated_at: "",
};

type ToastItem = {
  notification: NotificationItem;
  receivedAt: number;
};

type LiveToastItem = {
  notification: NotificationItem;
  eventType: string;
  receivedAt: number;
};

type NotificationContextValue = {
  items: NotificationItem[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  settings: NotificationSettings;
  refresh: () => Promise<void>;
  markRead: (id: number) => Promise<void>;
  markAllRead: () => Promise<void>;
  updateSettings: (patch: Partial<Pick<NotificationSettings, "sound_enabled" | "in_app_enabled" | "disabled_categories">>) => Promise<void>;
  reloadSettings: () => Promise<void>;
};

const NotificationContext = createContext<NotificationContextValue | null>(null);

const CATEGORY_ICONS: Record<string, unknown> = {
  CHALLENGES: flagIcon,
  COMPETITION: trophyIcon,
  LEADERBOARD: trophyIcon,
  CERTIFICATES: awardIcon,
  ANNOUNCEMENT: bellIcon,
  ACCOUNT: userRoundIcon,
  SECURITY: settingsIcon,
  PROGRESSION: awardIcon,
};

export function notificationCategoryIcon(category: string): unknown {
  return CATEGORY_ICONS[category] ?? bellIcon;
}

function isLiveActivity(item: NotificationItem): boolean {
  return Boolean(item.data && (item.data as Record<string, unknown>).live_activity === true);
}

function liveEventType(item: NotificationItem): string {
  const value = item.data && (item.data as Record<string, unknown>).event_type;
  return typeof value === "string" ? value : "SOLVE";
}

function liveSoundTone(eventType: string): LiveAnnouncementTone {
  if (eventType === "FIRST_BLOOD") return "FIRST_BLOOD";
  if (eventType === "MILESTONE") return "MILESTONE";
  return "SOLVE";
}

function liveIcon(eventType: string): unknown {
  if (eventType === "FIRST_BLOOD") return flameIcon;
  if (eventType === "MILESTONE") return trophyIcon;
  return flagIcon;
}

function previewText(message: string, max = 120): string {
  const clean = (message || "").replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const authenticated = Boolean(session?.user?.id);
  const userId = session?.user?.id ?? null;
  const pathname = location.pathname;

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<NotificationSettings>(DEFAULT_SETTINGS);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [liveToast, setLiveToast] = useState<LiveToastItem | null>(null);

  const seenIdsRef = useRef<Set<number>>(new Set());
  const liveSeenRef = useRef<Set<number>>(new Set());
  const initializedRef = useRef(false);
  const settingsRef = useRef(settings);
  const timersRef = useRef<Map<number, number>>(new Map());
  const itemsRef = useRef<NotificationItem[]>([]);
  const pathnameRef = useRef(pathname);
  const liveQueueRef = useRef<NotificationItem[]>([]);
  const liveActiveRef = useRef(false);
  const liveTimerRef = useRef<number | null>(null);
  const dequeueNextLiveRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const dismissToast = useCallback((notificationId: number) => {
    const timer = timersRef.current.get(notificationId);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(notificationId);
    }
    setToasts((current) => current.filter((toast) => toast.notification.id !== notificationId));
  }, []);

  const pushToast = useCallback(
    (notification: NotificationItem) => {
      const timer = timersRef.current.get(notification.id);
      if (timer) {
        window.clearTimeout(timer);
        timersRef.current.delete(notification.id);
      }
      setToasts((current) => {
        const withoutDuplicate = current.filter((toast) => toast.notification.id !== notification.id);
        return [...withoutDuplicate, { notification, receivedAt: Date.now() }].slice(-MAX_TOASTS);
      });
      const newTimer = window.setTimeout(() => {
        timersRef.current.delete(notification.id);
        setToasts((current) => current.filter((toast) => toast.notification.id !== notification.id));
      }, TOAST_DURATION_MS);
      timersRef.current.set(notification.id, newTimer);
    },
    [],
  );

  const dequeueNextLive = useCallback(() => {
    const next = liveQueueRef.current.shift() ?? null;
    if (!next) {
      liveActiveRef.current = false;
      liveTimerRef.current = null;
      setLiveToast(null);
      return;
    }
    liveActiveRef.current = true;
    const eventType = liveEventType(next);
    setLiveToast({ notification: next, eventType, receivedAt: Date.now() });

    const currentSettings = settingsRef.current;
    const category = next.category ?? next.kind;
    const muted =
      !currentSettings.sound_enabled ||
      !currentSettings.in_app_enabled ||
      (currentSettings.disabled_categories ?? []).includes(category);
    if (!muted) {
      if (typeof playLiveAnnouncementSound === "function") {
        playLiveAnnouncementSound(liveSoundTone(eventType));
      } else if (typeof playNotificationSound === "function") {
        playNotificationSound();
      }
    }
    liveTimerRef.current = window.setTimeout(() => dequeueNextLiveRef.current(), LIVE_TOAST_DURATION_MS);
  }, []);

  dequeueNextLiveRef.current = dequeueNextLive;

  const enqueueLive = useCallback((item: NotificationItem) => {
    if (!item || typeof item.id !== "number") return;
    if (liveSeenRef.current.has(item.id)) return;
    liveSeenRef.current.add(item.id);

    if (!itemsRef.current.some((existing) => existing.id === item.id)) {
      const nextItems = [item, ...itemsRef.current];
      itemsRef.current = nextItems;
      setItems(nextItems);
      setUnreadCount((count) => count + 1);
    }

    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (pathnameRef.current !== "/") return;

    const currentSettings = settingsRef.current;
    const category = item.category ?? item.kind;
    if (!currentSettings.in_app_enabled) return;
    if ((currentSettings.disabled_categories ?? []).includes(category)) return;

    liveQueueRef.current.push(item);
    if (!liveActiveRef.current) dequeueNextLiveRef.current();
  }, []);

  const applyPayload = useCallback(
    (data: { results: NotificationItem[]; unread_count: number }, { notify }: { notify: boolean }) => {
      const previousSeen = seenIdsRef.current;
      if (!initializedRef.current) {
        data.results.forEach((item) => {
          previousSeen.add(item.id);
          if (isLiveActivity(item)) liveSeenRef.current.add(item.id);
        });
        initializedRef.current = true;
      } else if (notify) {
        const fresh = data.results
          .filter((item) => !previousSeen.has(item.id))
          .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
        fresh.forEach((item) => previousSeen.add(item.id));
        const currentSettings = settingsRef.current;
        const inApp = currentSettings.in_app_enabled;
        // Live challenge announcements use their own one-second component and
        // sound. Keep them out of the generic two-second popup path.
        const toNotify = fresh.filter(
          (item) =>
            !item.read &&
            inApp &&
            !isLiveActivity(item) &&
            !(currentSettings.disabled_categories ?? []).includes(item.category ?? item.kind),
        );
        if (toNotify.length > 0) {
          if (currentSettings.sound_enabled) {
            playNotificationSound();
          }
          toNotify.forEach((item) => pushToast(item));
        }
      } else {
        data.results.forEach((item) => previousSeen.add(item.id));
      }
      setItems(data.results);
      setUnreadCount(data.unread_count);
      setError(null);
    },
    [pushToast],
  );

  const refresh = useCallback(async () => {
    if (!authenticated || typeof api.getNotifications !== "function") return;
    try {
      const data = await api.getNotifications({ limit: 200 });
      applyPayload(data, { notify: initializedRef.current });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Notifications could not be loaded.");
    }
  }, [authenticated, applyPayload]);

  const reloadSettings = useCallback(async () => {
    if (!authenticated || typeof api.getNotificationSettings !== "function") return;
    try {
      const data = await api.getNotificationSettings();
      settingsRef.current = data;
      setSettings(data);
    } catch {
      // Keep safe defaults when preferences cannot be loaded.
    }
  }, [authenticated]);

  // Load once per signed-in user, then poll for new private notifications.
  useEffect(() => {
    seenIdsRef.current = new Set();
    liveSeenRef.current = new Set();
    initializedRef.current = false;
    setItems([]);
    itemsRef.current = [];
    setUnreadCount(0);
    setError(null);
    setSettings(DEFAULT_SETTINGS);
    setToasts([]);
    setLiveToast(null);
    liveQueueRef.current = [];
    liveActiveRef.current = false;
    if (liveTimerRef.current) {
      window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    timersRef.current.clear();
    if (!authenticated) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    const boot = async () => {
      try {
        const [data] = await Promise.all([
          api.getNotifications({ limit: 200 }),
          reloadSettings(),
        ]);
        if (cancelled) return;
        applyPayload(data, { notify: false });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Notifications could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void boot();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "hidden") return;
      void refresh();
    }, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authenticated, userId]);

  // Live challenge announcements arrive over Server-Sent Events. The server
  // starts each stream after the latest notification id, so reconnects never
  // replay old announcements as new events.
  useEffect(() => {
    if (!authenticated) return undefined;
    if (typeof window === "undefined" || typeof EventSource === "undefined") return undefined;
    if (typeof notificationStreamUrl !== "function") return undefined;

    let source: EventSource;
    try {
      source = new EventSource(notificationStreamUrl(), { withCredentials: true });
    } catch {
      return undefined;
    }
    const handleLive = (event: Event) => {
      const raw = (event as MessageEvent).data;
      if (typeof raw !== "string") return;
      try {
        const item = JSON.parse(raw) as NotificationItem;
        if (item && typeof item.id === "number" && isLiveActivity(item)) {
          enqueueLive(item);
        }
      } catch {
        // Ignore malformed stream events.
      }
    };
    source.addEventListener("live-announcement", handleLive as EventListener);
    return () => {
      source.removeEventListener("live-announcement", handleLive as EventListener);
      source.close();
    };
  }, [authenticated, userId, enqueueLive]);

  // Unlock audio after the first eligible user interaction.
  useEffect(() => {
    const unlock = () => unlockNotificationAudio();
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => window.clearTimeout(timer));
      timersRef.current.clear();
      if (liveTimerRef.current) window.clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    },
    [],
  );

  const markRead = useCallback(async (id: number) => {
    try {
      const updated = await api.markNotificationRead(id);
      setItems((current) => current.map((item) => (item.id === id ? { ...item, ...updated } : item)));
      setUnreadCount((count) =>
        typeof updated.unread_count === "number" ? updated.unread_count : Math.max(0, count - 1),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "The notification could not be marked as read.");
    }
  }, []);

  const markAllRead = useCallback(async () => {
    try {
      const result = await api.markAllNotificationsRead();
      setUnreadCount(result.unread_count);
      const now = new Date().toISOString();
      setItems((current) => current.map((item) => (item.read ? item : { ...item, read: true, read_at: now })));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Notifications could not be marked as read.");
    }
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<Pick<NotificationSettings, "sound_enabled" | "in_app_enabled" | "disabled_categories">>) => {
      const updated = await api.updateNotificationSettings(patch);
      setSettings(updated);
      settingsRef.current = updated;
    },
    [],
  );

  const value = useMemo<NotificationContextValue>(
    () => ({
      items,
      unreadCount,
      loading,
      error,
      settings,
      refresh,
      markRead,
      markAllRead,
      updateSettings,
      reloadSettings,
    }),
    [items, unreadCount, loading, error, settings, refresh, markRead, markAllRead, updateSettings, reloadSettings],
  );

  const showLiveToast = liveToast && pathname === "/";

  return (
    <NotificationContext.Provider value={value}>
      {children}
      {showLiveToast && (
        <div className="ctf-live-announcement-layer" aria-live="assertive" aria-atomic="true">
          <div
            className={`ctf-live-announcement${liveToast.eventType === "FIRST_BLOOD" ? " is-first-blood" : liveToast.eventType === "MILESTONE" ? " is-milestone" : ""}`}
            role="status"
            data-live-announcement-id={liveToast.notification.id}
            data-event-type={liveToast.eventType}
          >
            <span className="ctf-live-announcement-icon" aria-hidden="true">
              <Icon icon={liveIcon(liveToast.eventType) as never} width={16} height={16} />
            </span>
            <span className="ctf-live-announcement-copy">
              <strong>{liveToast.notification.title}</strong>
              <span>{liveToast.notification.message}</span>
            </span>
          </div>
        </div>
      )}
      {toasts.length > 0 && (
        <div className="ctf-toast-stack" aria-live="polite" aria-atomic="false">
          {toasts.map((toast) => {
            const item = toast.notification;
            const category = item.category ?? item.kind;
            return (
              <div
                key={item.id}
                className="ctf-notification-toast"
                role="status"
                data-notification-id={item.id}
              >
                <button
                  type="button"
                  className="ctf-notification-toast-main"
                  onClick={() => {
                    dismissToast(item.id);
                    navigate(`/notifications?open=${item.id}`);
                  }}
                >
                  <span className="ctf-notification-toast-icon" aria-hidden="true">
                    <Icon icon={notificationCategoryIcon(category) as never} width={18} height={18} />
                  </span>
                  <span className="ctf-notification-toast-copy">
                    <strong>{item.title}</strong>
                    <span>{previewText(item.message)}</span>
                    <small>
                      {new Date(toast.receivedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                    </small>
                  </span>
                </button>
                <button
                  type="button"
                  className="ctf-notification-toast-close"
                  aria-label="Dismiss notification popup"
                  onClick={() => dismissToast(item.id)}
                >
                  <Icon icon={xIcon as never} width={15} height={15} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </NotificationContext.Provider>
  );
}

export function useNotifications(): NotificationContextValue {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error("useNotifications must be used inside NotificationProvider");
  }
  return context;
}

export function useOptionalNotifications(): NotificationContextValue | null {
  return useContext(NotificationContext);
}
