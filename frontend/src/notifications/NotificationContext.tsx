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
import { api, ApiError, notificationStreamUrl } from "../api/client";
import type { NotificationItem, NotificationSettings } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import {
  playLiveAnnouncementSound,
  playNotificationSound,
  unlockNotificationAudio,
  type LiveAnnouncementTone,
  type NotificationTone,
} from "./notificationSound";

const TOAST_DURATION_MS = 2000;
const LIVE_TOAST_DURATION_MS = 1000;
const MAX_TOASTS = 3;
const SSE_RECONNECT_BASE_MS = 1000;
const SSE_RECONNECT_MAX_MS = 30000;
const HTTP_FALLBACK_BASE_MS = 30000;
const HTTP_FALLBACK_MAX_MS = 120000;

const DEFAULT_SETTINGS: NotificationSettings = {
  sound_enabled: true,
  sound_tone: "CHIME",
  default_sound_tone: "CHIME",
  available_sound_tones: [
    { value: "CHIME", label: "Classic chime" },
    { value: "SOFT", label: "Soft pulse" },
    { value: "BELL", label: "Clear bell" },
  ],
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
  updateSettings: (patch: Partial<Pick<NotificationSettings, "sound_enabled" | "sound_tone" | "in_app_enabled" | "disabled_categories">>) => Promise<void>;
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

function parseEventPayload(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function jitteredDelay(base: number, max: number): number {
  const bounded = Math.min(max, base);
  const jitter = Math.floor(Math.random() * bounded * 0.2);
  return bounded + jitter;
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { session, logout } = useAuth();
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
  const cursorRef = useRef(0);
  const initializedRef = useRef(false);
  const settingsRef = useRef(settings);
  const timersRef = useRef<Map<number, number>>(new Map());
  const itemsRef = useRef<NotificationItem[]>([]);
  const unreadCountRef = useRef(0);
  const pathnameRef = useRef(pathname);
  const liveQueueRef = useRef<NotificationItem[]>([]);
  const liveActiveRef = useRef(false);
  const liveTimerRef = useRef<number | null>(null);
  const dequeueNextLiveRef = useRef<() => void>(() => undefined);
  const logoutRef = useRef(logout);

  useEffect(() => {
    logoutRef.current = logout;
  }, [logout]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    unreadCountRef.current = unreadCount;
  }, [unreadCount]);

  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const replaceItems = useCallback((next: NotificationItem[]) => {
    itemsRef.current = next;
    setItems(next);
  }, []);

  const setUnread = useCallback((value: number) => {
    const next = Math.max(0, value);
    unreadCountRef.current = next;
    setUnreadCount(next);
  }, []);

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

  const presentGenericNotifications = useCallback(
    (fresh: NotificationItem[]) => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const currentSettings = settingsRef.current;
      if (!currentSettings.in_app_enabled) return;
      const eligible = fresh.filter(
        (item) =>
          !item.read &&
          !isLiveActivity(item) &&
          !(currentSettings.disabled_categories ?? []).includes(item.category ?? item.kind),
      );
      if (eligible.length === 0) return;
      if (currentSettings.sound_enabled && typeof playNotificationSound === "function") {
        playNotificationSound((currentSettings.sound_tone as NotificationTone) || "CHIME");
      }
      eligible.forEach((item) => pushToast(item));
    },
    [pushToast],
  );

  const enqueueLiveToast = useCallback((item: NotificationItem) => {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (pathnameRef.current !== "/") return;
    const currentSettings = settingsRef.current;
    if (!currentSettings.in_app_enabled) return;
    if ((currentSettings.disabled_categories ?? []).includes(item.category ?? item.kind)) return;
    liveQueueRef.current.push(item);
    if (!liveActiveRef.current) dequeueNextLiveRef.current();
  }, []);

  const addNotification = useCallback(
    (item: NotificationItem, serverUnreadCount?: number): boolean => {
      if (!item || typeof item.id !== "number") return false;
      if (seenIdsRef.current.has(item.id)) return false;
      seenIdsRef.current.add(item.id);
      cursorRef.current = Math.max(cursorRef.current, item.id);
      const next = [item, ...itemsRef.current.filter((existing) => existing.id !== item.id)];
      replaceItems(next);
      if (typeof serverUnreadCount === "number") {
        setUnread(serverUnreadCount);
      } else if (!item.read) {
        setUnread(unreadCountRef.current + 1);
      }
      return true;
    },
    [replaceItems, setUnread],
  );

  const applyPayload = useCallback(
    (data: { results: NotificationItem[]; unread_count: number }, { notify }: { notify: boolean }) => {
      const results = Array.isArray(data.results) ? data.results : [];
      const alreadyInitialized = initializedRef.current;
      const fresh = results.filter((item) => !seenIdsRef.current.has(item.id));
      results.forEach((item) => {
        if (typeof item.id !== "number") return;
        seenIdsRef.current.add(item.id);
        cursorRef.current = Math.max(cursorRef.current, item.id);
      });
      initializedRef.current = true;
      replaceItems(results);
      setUnread(typeof data.unread_count === "number" ? data.unread_count : 0);
      setError(null);
      if (notify && alreadyInitialized && fresh.length > 0) {
        presentGenericNotifications(fresh);
      }
    },
    [presentGenericNotifications, replaceItems, setUnread],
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
      const merged = { ...DEFAULT_SETTINGS, ...data };
      settingsRef.current = merged;
      setSettings(merged);
    } catch {
      // Keep safe defaults when preferences cannot be loaded.
    }
  }, [authenticated]);

  // One boot and one SSE subscription per authenticated application session.
  // Route navigation does not touch this effect, so it never reconnects.
  useEffect(() => {
    seenIdsRef.current = new Set();
    cursorRef.current = 0;
    initializedRef.current = false;
    replaceItems([]);
    setUnread(0);
    setError(null);
    setSettings(DEFAULT_SETTINGS);
    settingsRef.current = DEFAULT_SETTINGS;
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

    let disposed = false;
    let cancelled = false;
    let source: EventSource | null = null;
    let connected = false;
    let reconnectTimer: number | null = null;
    let fallbackTimer: number | null = null;
    let reconnectAttempt = 0;
    let fallbackAttempt = 0;

    function closeSource() {
      if (!source) return;
      const current = source;
      source = null;
      connected = false;
      current.close();
    }

    function scheduleFallback() {
      if (disposed || connected || fallbackTimer !== null) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const base = HTTP_FALLBACK_BASE_MS * 2 ** Math.min(fallbackAttempt, 2);
      fallbackAttempt += 1;
      const delay = jitteredDelay(base, HTTP_FALLBACK_MAX_MS);
      fallbackTimer = window.setTimeout(() => {
        fallbackTimer = null;
        void runFallback();
      }, delay);
    }

    async function runFallback() {
      if (disposed || connected) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (typeof api.getNotificationCount !== "function") return;
      try {
        const result = await api.getNotificationCount();
        if (disposed || connected) return;
        if (typeof result.unread_count === "number" && result.unread_count !== unreadCountRef.current) {
          await refresh();
        } else if (typeof result.unread_count === "number") {
          setUnread(result.unread_count);
        }
        fallbackAttempt = 0;
      } catch (err) {
        if (disposed || connected) return;
        if (err instanceof ApiError && err.status === 401) {
          void logoutRef.current();
          return;
        }
        setError(err instanceof Error ? err.message : "Notifications could not be checked.");
      } finally {
        if (!disposed && !connected) scheduleFallback();
      }
    }

    function scheduleReconnect() {
      if (disposed) return;
      if (reconnectTimer !== null) return;
      closeSource();
      const base = SSE_RECONNECT_BASE_MS * 2 ** Math.min(reconnectAttempt, 5);
      reconnectAttempt += 1;
      const delay = jitteredDelay(base, SSE_RECONNECT_MAX_MS);
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delay);
      scheduleFallback();
    }

    function handleCreatedEvent(event: Event) {
      const raw = (event as MessageEvent).data;
      if (typeof raw !== "string") return;
      const parsed = parseEventPayload(raw);
      if (!parsed) return;
      const candidate = parsed.notification && typeof parsed.notification === "object"
        ? (parsed.notification as NotificationItem)
        : (parsed as unknown as NotificationItem);
      if (!candidate || typeof candidate.id !== "number") return;
      const serverUnread = typeof parsed.unread_count === "number" ? parsed.unread_count : undefined;
      const added = addNotification(candidate, serverUnread);
      if (!added) return;
      if (isLiveActivity(candidate)) {
        enqueueLiveToast(candidate);
      } else {
        presentGenericNotifications([candidate]);
      }
    }

    function handleReadEvent(event: Event) {
      const raw = (event as MessageEvent).data;
      if (typeof raw !== "string") return;
      const parsed = parseEventPayload(raw);
      if (!parsed) return;
      const nested = parsed.notification && typeof parsed.notification === "object"
        ? (parsed.notification as NotificationItem)
        : null;
      const id = typeof parsed.notification_id === "number"
        ? parsed.notification_id
        : nested?.id;
      if (typeof id === "number") {
        const readAt = nested?.read_at ?? new Date().toISOString();
        const exists = itemsRef.current.some((item) => item.id === id);
        if (exists) {
          replaceItems(
            itemsRef.current.map((item) =>
              item.id === id ? { ...item, ...(nested ?? {}), read: true, read_at: readAt } : item,
            ),
          );
        }
      }
      if (typeof parsed.unread_count === "number") setUnread(parsed.unread_count);
    }

    function handleUpdatedEvent(event: Event) {
      const raw = (event as MessageEvent).data;
      if (typeof raw !== "string") return;
      const parsed = parseEventPayload(raw);
      if (!parsed) return;
      const nested = parsed.notification && typeof parsed.notification === "object"
        ? (parsed.notification as NotificationItem)
        : null;
      if (nested && typeof nested.id === "number") {
        const exists = itemsRef.current.some((item) => item.id === nested.id);
        if (exists) {
          replaceItems(itemsRef.current.map((item) => (item.id === nested.id ? { ...item, ...nested } : item)));
        }
      }
      if (typeof parsed.unread_count === "number") setUnread(parsed.unread_count);
    }

    function handleCountEvent(event: Event) {
      const raw = (event as MessageEvent).data;
      if (typeof raw !== "string") return;
      const parsed = parseEventPayload(raw);
      if (parsed && typeof parsed.unread_count === "number") setUnread(parsed.unread_count);
    }

    function connect() {
      if (disposed) return;
      if (typeof EventSource === "undefined" || typeof notificationStreamUrl !== "function") {
        scheduleFallback();
        return;
      }
      closeSource();
      const cursor = cursorRef.current > 0 ? cursorRef.current : null;
      let nextSource: EventSource;
      try {
        nextSource = new EventSource(notificationStreamUrl(cursor), { withCredentials: true });
      } catch {
        scheduleReconnect();
        return;
      }
      source = nextSource;

      const isCurrent = () => source === nextSource && !disposed;

      const onReady = (event: Event) => {
        if (!isCurrent()) return;
        connected = true;
        reconnectAttempt = 0;
        fallbackAttempt = 0;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (fallbackTimer !== null) {
          window.clearTimeout(fallbackTimer);
          fallbackTimer = null;
        }
        const raw = (event as MessageEvent).data;
        const parsed = typeof raw === "string" ? parseEventPayload(raw) : null;
        if (parsed && typeof parsed.last_event_id === "number") {
          cursorRef.current = Math.max(cursorRef.current, parsed.last_event_id);
        }
        setError(null);
      };

      const onServerError = (event: Event) => {
        if (!isCurrent()) return;
        const raw = (event as MessageEvent).data;
        const parsed = typeof raw === "string" ? parseEventPayload(raw) : null;
        if (parsed?.code === "SESSION_EXPIRED") {
          closeSource();
          if (reconnectTimer !== null) {
            window.clearTimeout(reconnectTimer);
            reconnectTimer = null;
          }
          if (fallbackTimer !== null) {
            window.clearTimeout(fallbackTimer);
            fallbackTimer = null;
          }
          void logoutRef.current();
          return;
        }
        scheduleReconnect();
      };

      const onError = () => {
        if (!isCurrent()) return;
        closeSource();
        scheduleReconnect();
      };

      nextSource.addEventListener("connection.ready", onReady as EventListener);
      nextSource.addEventListener("connection.error", onServerError as EventListener);
      nextSource.addEventListener("notification.created", handleCreatedEvent as EventListener);
      // Compatibility with the previous live announcement event name.
      nextSource.addEventListener("live-announcement", handleCreatedEvent as EventListener);
      nextSource.addEventListener("notification.read", handleReadEvent as EventListener);
      nextSource.addEventListener("notification.updated", handleUpdatedEvent as EventListener);
      nextSource.addEventListener("notification.count_updated", handleCountEvent as EventListener);
      nextSource.addEventListener("error", onError as EventListener);
    }

    function onVisibilityChange() {
      if (disposed || typeof document === "undefined") return;
      if (document.visibilityState !== "visible") return;
      if (!connected && (source === null || source.readyState === 2)) {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        connect();
      }
    }

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }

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
        if (!cancelled) {
          setLoading(false);
          connect();
        }
      }
    };
    void boot();

    return () => {
      cancelled = true;
      disposed = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (fallbackTimer !== null) window.clearTimeout(fallbackTimer);
      reconnectTimer = null;
      fallbackTimer = null;
      closeSource();
    };
  }, [
    authenticated,
    userId,
    addNotification,
    applyPayload,
    enqueueLiveToast,
    presentGenericNotifications,
    refresh,
    reloadSettings,
    replaceItems,
    setUnread,
  ]);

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

  const markRead = useCallback(
    async (id: number) => {
      try {
        const updated = await api.markNotificationRead(id);
        const { unread_count: updatedUnread, ...updatedNotification } = updated as NotificationItem & {
          unread_count?: number;
        };
        replaceItems(
          itemsRef.current.map((item) =>
            item.id === id ? { ...item, ...updatedNotification, read: true } : item,
          ),
        );
        if (typeof updatedUnread === "number") {
          setUnread(updatedUnread);
        } else {
          const item = itemsRef.current.find((candidate) => candidate.id === id);
          if (item && !item.read) setUnread(unreadCountRef.current - 1);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "The notification could not be marked as read.");
      }
    },
    [replaceItems, setUnread],
  );

  const markAllRead = useCallback(async () => {
    try {
      const result = await api.markAllNotificationsRead();
      setUnread(result.unread_count);
      const now = new Date().toISOString();
      replaceItems(itemsRef.current.map((item) => (item.read ? item : { ...item, read: true, read_at: now })));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Notifications could not be marked as read.");
    }
  }, [replaceItems, setUnread]);

  const updateSettings = useCallback(
    async (patch: Partial<Pick<NotificationSettings, "sound_enabled" | "sound_tone" | "in_app_enabled" | "disabled_categories">>) => {
      const updated = await api.updateNotificationSettings(patch);
      const merged = { ...DEFAULT_SETTINGS, ...updated };
      settingsRef.current = merged;
      setSettings(merged);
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
