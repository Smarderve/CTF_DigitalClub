import { useEffect, useMemo, useState } from "react";
import { Icon } from "@iconify/react";
import bellIcon from "@iconify-icons/lucide/bell";
import checkCheckIcon from "@iconify-icons/lucide/check-check";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import { Link, useSearchParams } from "react-router-dom";
import type { NotificationItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import ParticipantAvatar from "../components/ParticipantAvatar";
import { errorMessage, formatDateTime, formatMessageTimestamps, labelFor, notificationCategoryLabels } from "../format";
import { notificationCategoryIcon, useNotifications } from "../notifications/NotificationContext";

const CATEGORY_OPTIONS = ["CHALLENGES", "COMPETITION", "ANNOUNCEMENT", "LEADERBOARD", "CERTIFICATES", "ACCOUNT", "SECURITY"];

type FilterName = "all" | "unread" | "read";

function defaultAction(category: string, item: NotificationItem): string {
  if (item.action_url || item.destination) return item.action_url || item.destination || "";
  if (category === "CHALLENGES") return "/challenges";
  if (category === "CERTIFICATES") return "/certificates";
  if (category === "LEADERBOARD") return "/leaderboard";
  if (category === "ANNOUNCEMENT") return "/announcements";
  if (category === "COMPETITION" && item.event?.slug) return `/events/${item.event.slug}/workspace`;
  if (category === "ACCOUNT" || category === "SECURITY") return "/settings";
  return "";
}

function preview(message: string, max = 105): string {
  const clean = (message || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export default function NotificationsPage() {
  const { session } = useAuth();
  const isGuest = session?.user.account_category === "GUEST";
  const tourTarget = isGuest ? "guest-notification-center" : "competitor-notification-center";
  const { items, unreadCount, loading, error, markRead, markAllRead } = useNotifications();
  const [params, setParams] = useSearchParams();
  const openParam = params.get("open");
  const [filter, setFilter] = useState<FilterName>("all");
  const [category, setCategory] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(openParam && /^\d+$/.test(openParam) ? Number(openParam) : null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | "all" | null>(null);

  const selected = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId]);

  useEffect(() => {
    if (openParam && /^\d+$/.test(openParam)) {
      const id = Number(openParam);
      setSelectedId(id);
      const target = items.find((item) => item.id === id);
      if (target && !target.read) {
        void markRead(id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openParam, items.length]);

  const filtered = useMemo(() => {
    return items.filter((item) => {
      const itemCategory = item.category ?? item.kind;
      if (filter === "unread" && item.read) return false;
      if (filter === "read" && !item.read) return false;
      if (category && itemCategory !== category) return false;
      return true;
    });
  }, [items, filter, category]);

  async function openNotification(item: NotificationItem) {
    setSelectedId(item.id);
    setActionError(null);
    const nextParams = new URLSearchParams(params);
    nextParams.set("open", String(item.id));
    setParams(nextParams, { replace: true });
    if (!item.read) {
      setBusyId(item.id);
      try {
        await markRead(item.id);
      } catch (err) {
        setActionError(errorMessage(err, "The notification could not be marked as read."));
      } finally {
        setBusyId(null);
      }
    }
  }

  async function handleMarkRead(item: NotificationItem) {
    setBusyId(item.id);
    setActionError(null);
    try {
      await markRead(item.id);
    } catch (err) {
      setActionError(errorMessage(err, "The notification could not be marked as read."));
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setBusyId("all");
    setActionError(null);
    try {
      await markAllRead();
    } catch (err) {
      setActionError(errorMessage(err, "Notifications could not be marked as read."));
    } finally {
      setBusyId(null);
    }
  }

  const selectedCategory = selected ? selected.category ?? selected.kind : "";
  const selectedAction = selected ? defaultAction(selectedCategory, selected) : "";
  const actionIsInternal = selectedAction.startsWith("/");

  return (
    <AppShell>
      <header className="ctf-page-head ctf-notif-head">
        <div>
          <h1>
            <Icon icon={bellIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
            Notifications
          </h1>
          <p className="ctf-muted">{unreadCount} unread notification{unreadCount === 1 ? "" : "s"}</p>
        </div>
        <button
          type="button"
          className="button button-secondary button-small"
          disabled={unreadCount === 0 || busyId === "all"}
          onClick={() => void handleMarkAllRead()}
        >
          <Icon icon={checkCheckIcon as never} width={15} height={15} aria-hidden="true" />
          {busyId === "all" ? "Marking…" : "Mark all as read"}
        </button>
      </header>

      {(error || actionError) && (
        <div className="alert alert-error" role="alert">
          {actionError || error}
        </div>
      )}

      <div className="ctf-notif-toolbar" data-tour={tourTarget}>
        <div className="ctf-notif-tabs" role="tablist" aria-label="Notification filter">
          {(["all", "unread", "read"] as FilterName[]).map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={filter === value}
              className={`ctf-notif-tab${filter === value ? " is-active" : ""}`}
              onClick={() => setFilter(value)}
            >
              {value === "all" ? "All" : value === "unread" ? "Unread" : "Read"}
            </button>
          ))}
        </div>
        <div className="ctf-notif-categories" aria-label="Notification category filter">
          <button
            type="button"
            className={`ctf-notif-chip${category === "" ? " is-active" : ""}`}
            onClick={() => setCategory("")}
          >
            All categories
          </button>
          {CATEGORY_OPTIONS.map((value) => (
            <button
              key={value}
              type="button"
              className={`ctf-notif-chip${category === value ? " is-active" : ""}`}
              onClick={() => setCategory(category === value ? "" : value)}
            >
              {labelFor(notificationCategoryLabels, value)}
            </button>
          ))}
        </div>
      </div>

      {loading && items.length === 0 && (
        <div className="ctf-card" role="status">
          <div className="ctf-card-body">
            <p className="ctf-muted">Loading notifications…</p>
          </div>
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="ctf-card">
          <div className="ctf-card-body">
            <p className="ctf-card-copy">
              {items.length === 0
                ? "No notifications yet. Competition updates and announcements will appear here."
                : "No notifications match these filters."}
            </p>
          </div>
        </div>
      )}

      {filtered.length > 0 && (
        <div className={`ctf-notif-layout${selected ? " has-detail" : ""}`}>
          <div className="ctf-notif-list" role="list">
            {filtered.map((item) => {
              const itemCategory = item.category ?? item.kind;
              const isSelected = item.id === selectedId;
              return (
                <article
                  key={item.id}
                  role="listitem"
                  className={`ctf-notif-item${item.read ? "" : " is-unread"}${isSelected ? " is-selected" : ""}`}
                >
                  <button
                    type="button"
                    className="ctf-notif-item-main"
                    onClick={() => void openNotification(item)}
                  >
                    <span className="ctf-notif-item-icon" aria-hidden="true">
                      <Icon icon={notificationCategoryIcon(itemCategory) as never} width={18} height={18} />
                    </span>
                    <span className="ctf-notif-item-copy">
                      <span className="ctf-notif-item-top">
                        <strong>{item.title}</strong>
                        {!item.read && <span className="ctf-unread-dot" aria-label="Unread" />}
                      </span>
                      <span className="ctf-notif-item-preview">{preview(item.message, 170)}</span>
                      <span className="ctf-notif-item-meta">
                        <span className="ctf-notif-item-category">{labelFor(notificationCategoryLabels, itemCategory)}</span>
                        <time dateTime={item.published_at ?? item.created_at}>
                          {formatDateTime(item.published_at ?? item.created_at)}
                        </time>
                      </span>
                    </span>
                  </button>
                  <div className="ctf-notif-item-actions">
                    {!item.read && (
                      <button
                        type="button"
                        className="ctf-notif-mark"
                        disabled={busyId === item.id}
                        onClick={() => void handleMarkRead(item)}
                      >
                        {busyId === item.id ? "…" : "Mark read"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          {selected && (
            <aside className="ctf-notif-detail" aria-label="Notification details">
              <div className="ctf-notif-detail-head">
                <span className="ctf-notif-detail-icon" aria-hidden="true">
                  <Icon icon={notificationCategoryIcon(selectedCategory) as never} width={20} height={20} />
                </span>
                <span className={`badge${selected.read ? "" : " badge-accent"}`}>
                  {selected.read ? "Read" : "Unread"}
                </span>
              </div>
              <h2>{selected.title}</h2>
              <dl className="ctf-notif-detail-meta">
                <div>
                  <dt>Category</dt>
                  <dd>{labelFor(notificationCategoryLabels, selectedCategory)}</dd>
                </div>
                {selected.sender?.name && (
                  <div>
                    <dt>Sender</dt>
                    <dd>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <ParticipantAvatar
                          name={selected.sender.name}
                          src={selected.sender.avatar_url}
                          variant={selected.sender.avatar_variant}
                          size="sm"
                        />
                        {selected.sender.name}
                      </span>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>Published</dt>
                  <dd>{formatDateTime(selected.published_at ?? selected.created_at)}</dd>
                </div>
                {selected.event && (
                  <div>
                    <dt>Competition</dt>
                    <dd>
                      <Link to={`/events/${selected.event.slug}/workspace`}>{selected.event.name}</Link>
                    </dd>
                  </div>
                )}
              </dl>
              <div className="ctf-notif-detail-body">
                <p>{formatMessageTimestamps(selected.message)}</p>
              </div>
              <div className="ctf-notif-detail-actions">
                {selectedAction && (
                  actionIsInternal ? (
                    <Link className="button button-small" to={selectedAction}>
                      Open
                    </Link>
                  ) : (
                    <a className="button button-small" href={selectedAction} target="_blank" rel="noreferrer">
                      <Icon icon={externalLinkIcon as never} width={14} height={14} aria-hidden="true" />
                      Open link
                    </a>
                  )
                )}
                {!selected.read && (
                  <button
                    type="button"
                    className="button button-secondary button-small"
                    disabled={busyId === selected.id}
                    onClick={() => void handleMarkRead(selected)}
                  >
                    Mark as read
                  </button>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </AppShell>
  );
}
