import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AnnouncementItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import AdminNav from "../../components/AdminNav";
import { PageShell, TopBar } from "../../components/Layout";

export default function AdminAnnouncementsPage() {
  const { session } = useAuth();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [form, setForm] = useState({ event_id: "", title: "", body: "", audience: "PUBLIC" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api.getAdminAnnouncements();
      setItems(data.results);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcements could not be loaded.");
    }
  }, []);

  useEffect(() => {
    void load();
    void (api as unknown as { getAdminEvents: () => Promise<{ results: AdminEvent[] }> }).getAdminEvents().then((data) => {
      setEvents(data.results);
      if (data.results.length > 0) setForm((current) => ({ ...current, event_id: String(data.results[0].id) }));
    }).catch(() => undefined);
  }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      await api.createAnnouncement({ ...form, event_id: Number(form.event_id) });
      setForm({ ...form, title: "", body: "" });
      setNotice("Draft announcement created.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be created.");
    }
  };

  const publish = async (item: AnnouncementItem) => {
    setNotice("");
    setError("");
    try {
      await api.publishAnnouncement(item.id);
      setNotice("Announcement published and notifications sent.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be published.");
    }
  };

  const edit = async (item: AnnouncementItem) => {
    const body = window.prompt("Update announcement text", item.body);
    if (body === null) return;
    try {
      await api.updateAnnouncement(item.id, { body });
      setNotice("Announcement updated; the previous version was kept in history.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be updated.");
    }
  };

  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        <AdminNav />
        <div className="section-head">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Announcements</h1>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <section className="section-block panel">
          <h2>Create draft</h2>
          <form className="stack-form" onSubmit={create}>
            <div className="field-row">
              <div className="field">
                <label htmlFor="ann-event">Event</label>
                <select id="ann-event" value={form.event_id} onChange={(e) => setForm({ ...form, event_id: e.target.value })} required>
                  <option value="">Select event</option>
                  {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="ann-audience">Audience</label>
                <select id="ann-audience" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })}>
                  {["PUBLIC", "COMPETITORS", "GUESTS", "ADMINISTRATORS"].map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </div>
            </div>
            <div className="field"><label htmlFor="ann-title">Title</label><input id="ann-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
            <div className="field"><label htmlFor="ann-body">Message</label><textarea id="ann-body" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required /></div>
            <button className="button" type="submit" disabled={!form.event_id}>Save draft</button>
          </form>
        </section>
        <section className="section-block">
          <h2>All announcements</h2>
          {items.length === 0 ? <p className="muted">No announcements yet.</p> : items.map((item) => (
            <article key={item.id} className="panel panel-subtle">
              <div className="section-head">
                <div>
                  <h3>{item.title}</h3>
                  <p className="hint">{item.event.name} · {item.audience} · {item.status} {item.published_at ? `· published ${new Date(item.published_at).toLocaleString()}` : ""}</p>
                </div>
                <div className="row-actions">
                  <button className="button button-secondary button-small" type="button" onClick={() => void edit(item)}>Edit</button>
                  {item.status !== "PUBLISHED" && <button className="button button-small" type="button" onClick={() => void publish(item)}>Publish</button>}
                </div>
              </div>
              <p className="prose">{item.body}</p>
              {(item.revisions ?? []).length > 0 && <p className="hint">{item.revisions?.length} earlier version(s) kept.</p>}
            </article>
          ))}
        </section>
      </PageShell>
    </>
  );
}
