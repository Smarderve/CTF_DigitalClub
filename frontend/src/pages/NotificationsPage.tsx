import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import type { NotificationItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { PageShell, TopBar } from "../components/Layout";
import { errorMessage, formatDateTime } from "../format";

export default function NotificationsPage() {
  const { session } = useAuth();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | "all" | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getNotifications();
      setItems(data.results);
      setUnreadCount(data.unread_count);
    } catch (err) {
      setError(errorMessage(err, "Notifications could not be loaded."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function markRead(id: number) {
    setBusyId(id);
    setActionError(null);
    try {
      const updated = await api.markNotificationRead(id);
      setItems((current) => current.map((item) => (item.id === id ? updated : item)));
      setUnreadCount((count) => Math.max(0, count - 1));
    } catch (err) {
      setActionError(errorMessage(err, "The notification could not be marked as read."));
    } finally {
      setBusyId(null);
    }
  }

  async function markAllRead() {
    setBusyId("all");
    setActionError(null);
    try {
      const result = await api.markAllNotificationsRead();
      setUnreadCount(result.unread_count);
      setItems((current) => current.map((item) => ({ ...item, read: true })));
    } catch (err) {
      setActionError(errorMessage(err, "Notifications could not be marked as read."));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
        <Link to="/events">Events</Link>
        <Link to="/applications">My applications</Link>
        <Link to="/notifications">Notifications</Link>
        {session?.is_administrator && <Link to="/admin">Admin</Link>}
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        <section className="landing-head">
          <p className="eyebrow">In-app notifications</p>
          <h1>Notifications.</h1>
          <p className="lead">Messages about registration, verification, reservations and decisions appear here. Email delivery is not enabled.</p>
        </section>

        {actionError && (
          <div className="alert alert-error" role="alert">
            {actionError}
          </div>
        )}
        <div className="toolbar">
          <span className="muted">
            {unreadCount} unread notification{unreadCount === 1 ? "" : "s"}
          </span>
          <button
            type="button"
            className="button button-secondary button-small"
            disabled={unreadCount === 0 || busyId === "all"}
            onClick={() => void markAllRead()}
          >
            {busyId === "all" ? "Marking…" : "Mark all as read"}
          </button>
        </div>

        {loading && (
          <div className="section-block" role="status">
            <p className="muted">Loading notifications…</p>
          </div>
        )}
        {!loading && error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {!loading && !error && items.length === 0 && (
          <div className="section-block">
            <h2>No notifications</h2>
            <p className="muted">Registration updates will appear here.</p>
          </div>
        )}
        {!loading && !error && items.length > 0 && (
          <div className="list-stack">
            {items.map((item) => (
              <article key={item.id} className={item.read ? "panel" : "panel panel-unread"}>
                <div className="panel-head">
                  <div>
                    <h3>{item.title}</h3>
                    <p className="muted">
                      {formatDateTime(item.created_at)}
                      {item.event ? (
                        <>
                          {" · "}
                          <Link to={`/events/${item.event.slug}`}>{item.event.name}</Link>
                        </>
                      ) : null}
                    </p>
                  </div>
                  <span className={item.read ? "badge" : "badge badge-accent"}>{item.read ? "Read" : "Unread"}</span>
                </div>
                <p>{item.message}</p>
                {!item.read && (
                  <div className="actions">
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      disabled={busyId === item.id}
                      onClick={() => void markRead(item.id)}
                    >
                      {busyId === item.id ? "Marking…" : "Mark as read"}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </PageShell>
    </>
  );
}
