import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Icon } from "@iconify/react";
import megaphoneIcon from "@iconify-icons/lucide/megaphone";
import { api, ApiError } from "../../api/client";
import type {
  AdminEvent,
  AnnouncementAnalytics,
  AnnouncementItem,
  AnnouncementPreview,
  AnnouncementRecipient,
  University,
} from "../../api/types";
import Dialog from "../../components/Dialog";
import {
  announcementStatusLabels,
  announcementTargetLabels,
  formatDateTime,
  labelFor,
  notificationCategoryLabels,
  statusClass,
} from "../../format";

const CATEGORY_OPTIONS = ["CHALLENGES", "COMPETITION", "ANNOUNCEMENT", "LEADERBOARD", "CERTIFICATES", "ACCOUNT", "SECURITY"];
const TARGET_OPTIONS = ["ALL", "UNIVERSITY", "COMPETITORS", "GUESTS", "INDIVIDUALS"];

type FormState = {
  event_id: string;
  title: string;
  body: string;
  category: string;
  target_type: string;
  target_university_id: string;
  target_user_ids: number[];
  action_url: string;
};

const EMPTY_FORM: FormState = {
  event_id: "",
  title: "",
  body: "",
  category: "ANNOUNCEMENT",
  target_type: "ALL",
  target_university_id: "",
  target_user_ids: [],
  action_url: "",
};

const EMPTY_ANALYTICS: AnnouncementAnalytics = {
  total_published: 0,
  total_recipients: 0,
  total_read: 0,
  total_unread: 0,
  read_percentage: 0,
};

export default function AdminAnnouncementsPage() {
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [universities, setUniversities] = useState<University[]>([]);
  const [recipients, setRecipients] = useState<AnnouncementRecipient[]>([]);
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [analytics, setAnalytics] = useState<AnnouncementAnalytics>(EMPTY_ANALYTICS);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [recipientSearch, setRecipientSearch] = useState("");
  const [preview, setPreview] = useState<AnnouncementPreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState<"draft" | "publish" | null>(null);
  const [editing, setEditing] = useState<AnnouncementItem | null>(null);
  const [editForm, setEditForm] = useState({ title: "", body: "", category: "ANNOUNCEMENT", action_url: "" });
  const [savingEdit, setSavingEdit] = useState(false);
  const [publishingId, setPublishingId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api.getAdminAnnouncements();
      setItems(data.results);
      setAnalytics(data.analytics ?? EMPTY_ANALYTICS);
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
    api
      .getUniversities()
      .then((data) => setUniversities(data.results))
      .catch(() => undefined);
  }, [load]);

  useEffect(() => {
    if (!form.event_id) {
      setRecipients([]);
      return;
    }
    let cancelled = false;
    api
      .getAnnouncementRecipients(Number(form.event_id))
      .then((data) => {
        if (!cancelled) setRecipients(data.results);
      })
      .catch(() => {
        if (!cancelled) setRecipients([]);
      });
    return () => {
      cancelled = true;
    };
  }, [form.event_id]);

  // Changing the event clears individual participants from a different event.
  useEffect(() => {
    setForm((current) => (current.target_user_ids.length ? { ...current, target_user_ids: [] } : current));
    setPreview(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.event_id]);

  const filteredRecipients = useMemo(() => {
    const query = recipientSearch.trim().toLowerCase();
    if (!query) return recipients;
    return recipients.filter((item) =>
      `${item.username} ${item.full_name} ${item.email} ${item.university?.short_name ?? ""}`.toLowerCase().includes(query),
    );
  }, [recipients, recipientSearch]);

  function buildPayload(): Record<string, unknown> {
    const payload: Record<string, unknown> = {
      event_id: Number(form.event_id),
      title: form.title.trim(),
      body: form.body.trim(),
      category: form.category,
      target_type: form.target_type,
      action_url: form.action_url.trim(),
    };
    if (form.target_type === "UNIVERSITY") payload.target_university_id = Number(form.target_university_id);
    if (form.target_type === "INDIVIDUALS") payload.target_user_ids = form.target_user_ids;
    return payload;
  }

  function validateClient(): string | null {
    if (!form.event_id) return "Choose an event.";
    if (!form.title.trim()) return "Enter a notification title.";
    if (!form.body.trim()) return "Write the notification message.";
    if (form.target_type === "UNIVERSITY" && !form.target_university_id) return "Choose a university.";
    if (form.target_type === "INDIVIDUALS" && form.target_user_ids.length === 0) return "Choose at least one participant.";
    return null;
  }

  const resetComposer = () => {
    setForm((current) => ({ ...current, title: "", body: "", action_url: "", target_user_ids: [] }));
    setRecipientSearch("");
    setPreview(null);
  };

  const checkRecipients = async () => {
    const problem = validateClient();
    if (problem) {
      setError(problem);
      return;
    }
    setPreviewing(true);
    setError("");
    try {
      const data = await api.previewAnnouncement(buildPayload());
      setPreview(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Recipient preview could not be loaded.");
    } finally {
      setPreviewing(false);
    }
  };

  const createAnnouncement = async (mode: "draft" | "publish") => {
    const problem = validateClient();
    if (problem) {
      setError(problem);
      setNotice("");
      return;
    }
    setSaving(mode);
    setNotice("");
    setError("");
    try {
      const created = await api.createAnnouncement(buildPayload());
      if (mode === "publish") {
        const published = await api.publishAnnouncement(created.id);
        const delivered = published.stats?.intended_recipients ?? created.stats?.intended_recipients ?? 0;
        setNotice(`Announcement published and delivered to ${delivered} recipient${delivered === 1 ? "" : "s"}.`);
        resetComposer();
      } else {
        setNotice("Draft saved. Preview or publish it when ready.");
        setForm((current) => ({ ...current, title: "", body: "", action_url: "" }));
        setPreview(null);
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be saved.");
    } finally {
      setSaving(null);
    }
  };

  const publish = async (item: AnnouncementItem) => {
    setPublishingId(item.id);
    setNotice("");
    setError("");
    try {
      const published = await api.publishAnnouncement(item.id);
      const delivered = published.stats?.intended_recipients ?? 0;
      setNotice(`Announcement published to ${delivered} recipient${delivered === 1 ? "" : "s"}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be published.");
    } finally {
      setPublishingId(null);
    }
  };

  const openEdit = (item: AnnouncementItem) => {
    setEditing(item);
    setEditForm({
      title: item.title,
      body: item.body,
      category: item.category ?? "ANNOUNCEMENT",
      action_url: item.action_url ?? "",
    });
  };

  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editing) return;
    setSavingEdit(true);
    setNotice("");
    setError("");
    try {
      await api.updateAnnouncement(editing.id, {
        title: editForm.title,
        body: editForm.body,
        category: editForm.category,
        action_url: editForm.action_url,
      });
      setNotice("Announcement updated; the previous version was kept in history.");
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Announcement could not be updated.");
    } finally {
      setSavingEdit(false);
    }
  };

  const targetSummary = (value: string) => labelFor(announcementTargetLabels, value);

  return (
    <>
      <div className="admin-page">
        <div className="section-head" data-tour="admin-announcements">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>
              <Icon icon={megaphoneIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
              Notifications &amp; Announcements
            </h1>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}

        <section className="ctf-admin-metrics" aria-label="Announcement analytics">
          <div className="ctf-metric-card">
            <span>Published</span>
            <strong>{analytics.total_published}</strong>
          </div>
          <div className="ctf-metric-card">
            <span>Intended recipients</span>
            <strong>{analytics.total_recipients}</strong>
          </div>
          <div className="ctf-metric-card">
            <span>Read</span>
            <strong>{analytics.total_read}</strong>
          </div>
          <div className="ctf-metric-card">
            <span>Unread</span>
            <strong>{analytics.total_unread}</strong>
          </div>
          <div className="ctf-metric-card">
            <span>Read rate</span>
            <strong>{analytics.read_percentage}%</strong>
          </div>
        </section>

        <div className="ctf-announce-admin-grid">
          <section className="panel ctf-announce-compose">
            <h2>Compose notification</h2>
            <p className="hint" style={{ marginBottom: 12 }}>
              Drafts are private until published. Published announcements are stored once and delivered as a private notification to each intended recipient.
            </p>
            <form className="stack-form" onSubmit={(event) => { event.preventDefault(); void createAnnouncement("draft"); }}>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="ann-event">Event</label>
                  <select id="ann-event" value={form.event_id} onChange={(e) => setForm({ ...form, event_id: e.target.value })} required>
                    <option value="">Select event</option>
                    {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ann-category">Category</label>
                  <select id="ann-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {CATEGORY_OPTIONS.map((value) => (
                      <option key={value} value={value}>{labelFor(notificationCategoryLabels, value)}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="ann-target">Recipients</label>
                  <select
                    id="ann-target"
                    value={form.target_type}
                    onChange={(e) => {
                      const nextTarget = e.target.value;
                      setForm({
                        ...form,
                        target_type: nextTarget,
                        target_university_id: "",
                        target_user_ids: [],
                      });
                      setPreview(null);
                    }}
                  >
                    {TARGET_OPTIONS.map((value) => (
                      <option key={value} value={value}>{targetSummary(value)}</option>
                    ))}
                  </select>
                </div>
                {form.target_type === "UNIVERSITY" && (
                  <div className="field">
                    <label htmlFor="ann-university">University</label>
                    <select
                      id="ann-university"
                      value={form.target_university_id}
                      onChange={(e) => { setForm({ ...form, target_university_id: e.target.value }); setPreview(null); }}
                    >
                      <option value="">Select university</option>
                      {universities.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.short_name && item.short_name !== item.name ? `${item.short_name} — ${item.name}` : item.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {form.target_type === "INDIVIDUALS" && (
                <div className="field">
                  <label htmlFor="ann-recipient-search">Individual participants ({form.target_user_ids.length} selected)</label>
                  <input
                    id="ann-recipient-search"
                    value={recipientSearch}
                    placeholder="Search by name, username, email or university"
                    onChange={(e) => setRecipientSearch(e.target.value)}
                  />
                  <div className="ctf-recipient-picker" role="group" aria-label="Select individual participants">
                    {filteredRecipients.length === 0 && <p className="hint">No registered participants found for this event.</p>}
                    {filteredRecipients.map((person) => {
                      const checked = form.target_user_ids.includes(person.id);
                      return (
                        <label key={person.id} className="ctf-recipient-option">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              setForm({
                                ...form,
                                target_user_ids: checked
                                  ? form.target_user_ids.filter((id) => id !== person.id)
                                  : [...form.target_user_ids, person.id],
                              });
                              setPreview(null);
                            }}
                          />
                          <span>
                            <strong>{person.full_name || person.username}</strong>
                            <small>
                              @{person.username}
                              {person.university ? ` · ${person.university.short_name || person.university.name}` : ""}
                              {" · "}{person.audience === "GUEST" ? "Guest" : "Challenger"}
                            </small>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="field">
                <label htmlFor="ann-title">Title</label>
                <input id="ann-title" value={form.title} maxLength={180} onChange={(e) => { setForm({ ...form, title: e.target.value }); setPreview(null); }} required />
              </div>
              <div className="field">
                <label htmlFor="ann-body">Message</label>
                <textarea id="ann-body" rows={4} value={form.body} onChange={(e) => { setForm({ ...form, body: e.target.value }); setPreview(null); }} required />
              </div>
              <div className="field">
                <label htmlFor="ann-action">Action link (optional)</label>
                <input
                  id="ann-action"
                  value={form.action_url}
                  placeholder="/challenges or /certificates"
                  onChange={(e) => { setForm({ ...form, action_url: e.target.value }); setPreview(null); }}
                />
                <small className="hint">Internal path such as /challenges, /certificates, /leaderboard or an https link.</small>
              </div>

              <div className="ctf-preview-card" aria-label="Notification preview">
                <span className="ctf-preview-label">Preview</span>
                <strong>{form.title || "Notification title"}</strong>
                <p>{form.body || "Your message will appear here."}</p>
                <small>
                  {labelFor(notificationCategoryLabels, form.category)} · {targetSummary(form.target_type)}
                  {preview ? ` · ${preview.target_count} recipient${preview.target_count === 1 ? "" : "s"}` : ""}
                </small>
                {preview && preview.sample_recipients.length > 0 && (
                  <p className="hint">
                    Includes: {preview.sample_recipients.slice(0, 5).map((person) => `@${person.username}`).join(", ")}
                    {preview.target_count > 5 ? ` and ${preview.target_count - 5} more` : ""}
                  </p>
                )}
              </div>

              <div className="row-actions">
                <button className="button button-secondary button-small" type="button" disabled={previewing} onClick={() => void checkRecipients()}>
                  {previewing ? "Checking…" : "Preview recipients"}
                </button>
                <button className="button button-secondary button-small" type="submit" disabled={saving !== null || !form.event_id}>
                  {saving === "draft" ? "Saving…" : "Save draft"}
                </button>
                <button className="button button-small" type="button" disabled={saving !== null || !form.event_id} onClick={() => void createAnnouncement("publish")}>
                  {saving === "publish" ? "Publishing…" : "Publish now"}
                </button>
              </div>
            </form>
          </section>

          <section className="panel ctf-announce-history">
            <div className="section-head">
              <h2>Publication history</h2>
              <span className="muted">{items.length} announcement{items.length === 1 ? "" : "s"}</span>
            </div>
            {items.length === 0 ? (
              <div className="empty-state">No announcements yet. Compose one to reach participants.</div>
            ) : (
              <div className="list-stack">
                {items.map((item) => {
                  const isSystem = item.source === "SYSTEM";
                  const stats = item.stats;
                  return (
                    <article key={item.id} className="ctf-announce-history-item">
                      <div className="panel-head">
                        <div>
                          <h3>{item.title}</h3>
                          <p className="hint">
                            {item.event.name} · {labelFor(notificationCategoryLabels, item.category)} ·{" "}
                            <span className={statusClass(item.status ?? "")}>{labelFor(announcementStatusLabels, item.status)}</span>
                            {isSystem ? " · Automatic platform notification" : ""}
                            {item.published_at ? ` · published ${formatDateTime(item.published_at)}` : ""}
                          </p>
                        </div>
                        {!isSystem && (
                          <div className="row-actions">
                            {item.status !== "PUBLISHED" && (
                              <>
                                <button className="button button-secondary button-small" type="button" onClick={() => openEdit(item)}>
                                  Edit
                                </button>
                                <button
                                  className="button button-small"
                                  type="button"
                                  disabled={publishingId === item.id}
                                  onClick={() => void publish(item)}
                                >
                                  {publishingId === item.id ? "Publishing…" : "Publish"}
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                      <p className="prose">{item.body}</p>
                      <div className="ctf-announce-meta">
                        <span>Target: {targetSummary(item.target_type ?? "ALL")}</span>
                        {item.target_university && <span>University: {item.target_university.short_name || item.target_university.name}</span>}
                        {item.target_users && item.target_users.length > 0 && (
                          <span>Recipients: {item.target_users.map((person) => `@${person.username}`).join(", ")}</span>
                        )}
                        {item.action_url && <span>Action: {item.action_url}</span>}
                        {stats && item.status === "PUBLISHED" && !isSystem && (
                          <span>
                            Delivered: {stats.intended_recipients} · Read: {stats.read_count}/{stats.intended_recipients} ({stats.read_percentage}%) · Unread: {stats.unread_count}
                          </span>
                        )}
                        {isSystem && item.source === "SYSTEM" && item.status === "PUBLISHED" && (
                          <span>Automatic platform notification · Read tracking enabled</span>
                        )}
                      </div>
                      {(item.revisions ?? []).length > 0 && (
                        <p className="hint">{(item.revisions ?? []).length} earlier version(s) kept in history.</p>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <Dialog
          open={editing !== null}
          title="Edit announcement"
          description="The previous version is kept in the announcement history."
          onClose={() => setEditing(null)}
        >
          {editing && (
            <form className="stack-form" onSubmit={saveEdit}>
              <div className="field">
                <label htmlFor="ann-edit-title">Title</label>
                <input id="ann-edit-title" value={editForm.title} onChange={(event) => setEditForm({ ...editForm, title: event.target.value })} required />
              </div>
              <div className="field">
                <label htmlFor="ann-edit-category">Category</label>
                <select id="ann-edit-category" value={editForm.category} onChange={(event) => setEditForm({ ...editForm, category: event.target.value })}>
                  {CATEGORY_OPTIONS.map((value) => (
                    <option key={value} value={value}>{labelFor(notificationCategoryLabels, value)}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="ann-edit-body">Message</label>
                <textarea id="ann-edit-body" rows={5} value={editForm.body} onChange={(event) => setEditForm({ ...editForm, body: event.target.value })} required />
              </div>
              <div className="field">
                <label htmlFor="ann-edit-action">Action link</label>
                <input id="ann-edit-action" value={editForm.action_url} onChange={(event) => setEditForm({ ...editForm, action_url: event.target.value })} />
              </div>
              <div className="dialog-actions">
                <button className="button button-secondary" type="button" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button className="button" type="submit" disabled={savingEdit || !editForm.title.trim() || !editForm.body.trim()}>
                  {savingEdit ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          )}
        </Dialog>
      </div>
    </>
  );
}
