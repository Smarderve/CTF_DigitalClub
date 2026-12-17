import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AnnouncementItem } from "../../api/types";
import Dialog from "../../components/Dialog";
import { PageShell, TopBar } from "../../components/Layout";
import {
  announcementAudienceLabels,
  announcementStatusLabels,
  formatDateTime,
  labelFor,
  statusClass,
} from "../../format";

export default function AdminAnnouncementsPage() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [form, setForm] = useState({ event_id: "", title: "", body: "", audience: "PUBLIC" });
  const [editing, setEditing] = useState<AnnouncementItem | null>(null);
  const [editBody, setEditBody] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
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
    api
      .getAdminEvents()
      .then((data) => {
        setEvents(data.results);
        if (data.results.length > 0) setForm((current) => ({ ...current, event_id: String(data.results[0].id) }));
      })
      .catch(() => undefined);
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

  const openEdit = (item: AnnouncementItem) => {
    setEditing(item);
    setEditBody(item.body);
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    setNotice("");
    setError("");
    try {
      await api.updateAnnouncement(editing.id, { body: editBody });
      setNotice("Announcement updated; the previous version was kept in history.");
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be updated.");
    } finally {
      setSavingEdit(false);
    }
  };

  return (
    <>
      <TopBar />
      <PageShell>
        <div className="section-head">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Announcements</h1>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <section className="panel">
          <h2>Create draft</h2>
          <p className="hint" style={{ marginBottom: 12 }}>Drafts are not visible to participants until you publish them.</p>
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
                  {Object.entries(announcementAudienceLabels).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="ann-title">Title</label>
              <input id="ann-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            </div>
            <div className="field">
              <label htmlFor="ann-body">Message</label>
              <textarea id="ann-body" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} required />
            </div>
            <div>
              <button className="button" type="submit" disabled={!form.event_id}>Save draft</button>
            </div>
          </form>
        </section>

        <section className="section-block">
          <div className="section-head">
            <h2>All announcements</h2>
            <span className="muted">{items.length} announcement{items.length === 1 ? "" : "s"}</span>
          </div>
          {items.length === 0 ? (
            <div className="empty-state">No announcements yet. Create a draft above.</div>
          ) : (
            <div className="list-stack">
              {items.map((item) => (
                <article key={item.id} className="panel">
                  <div className="panel-head">
                    <div>
                      <h3>{item.title}</h3>
                      <p className="hint">
                        {item.event.name} · {labelFor(announcementAudienceLabels, item.audience)} ·{" "}
                        <span className={statusClass(item.status ?? "")}>{labelFor(announcementStatusLabels, item.status)}</span>
                        {item.published_at ? ` · published ${formatDateTime(item.published_at)}` : ""}
                      </p>
                    </div>
                    <div className="row-actions">
                      <button className="button button-secondary button-small" type="button" onClick={() => openEdit(item)}>
                        Edit
                      </button>
                      {item.status !== "PUBLISHED" && (
                        <button className="button button-small" type="button" onClick={() => void publish(item)}>
                          Publish
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="prose">{item.body}</p>
                  {(item.revisions ?? []).length > 0 && (
                    <p className="hint">{(item.revisions ?? []).length} earlier version(s) kept in history.</p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <Dialog
          open={editing !== null}
          title="Edit announcement"
          description="The previous version is kept in the announcement history."
          onClose={() => setEditing(null)}
        >
          {editing && (
            <form className="stack-form" onSubmit={saveEdit}>
              <p className="hint" style={{ marginBottom: 8 }}>{editing.title}</p>
              <div className="field">
                <label htmlFor="ann-edit-body">Message</label>
                <textarea
                  id="ann-edit-body"
                  value={editBody}
                  onChange={(event) => setEditBody(event.target.value)}
                  required
                />
              </div>
              <div className="dialog-actions">
                <button className="button button-secondary" type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button className="button" type="submit" disabled={savingEdit || !editBody.trim()}>
                  {savingEdit ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          )}
        </Dialog>
      </PageShell>
    </>
  );
}
