import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, ChallengeItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { PageShell, TopBar } from "../../components/Layout";
import {
  challengeStateLabels,
  difficultyLabels,
  formatBytes,
  labelFor,
  pointsModeLabels,
  statusClass,
} from "../../format";

export default function AdminChallengesPage() {
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [eventId, setEventId] = useState<number | "">("");
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ title: "", category: "Web", difficulty: "EASY", description: "", points_mode: "FIXED", fixed_points: "100", initial_points: "500", minimum_points: "100", decay_span: "20", hint_limit: "" });
  const [flags, setFlags] = useState<Record<number, string>>({});
  const [hintForms, setHintForms] = useState<Record<number, { title: string; body: string; order: string }>>({});

  const load = useCallback(async (targetId?: number | "") => {
    try {
      const selected = targetId ?? eventId;
      const data = await api.getAdminChallenges(typeof selected === "number" ? selected : undefined);
      setChallenges(data.results);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenges could not be loaded.");
    }
  }, [eventId]);

  useEffect(() => {
    let cancelled = false;
    const loadEvents = async () => {
      try {
        const data = await api.getAdminEvents();
        if (cancelled) return;
        setEvents(data.results);
        if (data.results.length > 0 && eventId === "") setEventId(data.results[0].id);
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Events could not be loaded.");
      }
    };
    void loadEvents();
    void load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    void load(eventId);
  }, [eventId, load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (eventId === "") return;
    try {
      await api.createChallenge({
        event_id: eventId,
        ...form,
        fixed_points: Number(form.fixed_points),
        initial_points: Number(form.initial_points),
        minimum_points: Number(form.minimum_points),
        decay_span: Number(form.decay_span),
        hint_limit: form.hint_limit === "" ? null : Number(form.hint_limit),
      });
      setForm({ ...form, title: "", description: "" });
      setNotice("Challenge created as a draft. Configure its flag, then publish it.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be created.");
    }
  };

  const updateState = async (challenge: ChallengeItem, state: string) => {
    try {
      await api.updateChallenge(challenge.id, { state });
      setNotice(`Challenge ${challenge.title} is now ${state}.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be updated.");
    }
  };

  const saveFlag = async (id: number) => {
    if (!flags[id]) return;
    try {
      await api.setChallengeFlag(id, flags[id], "Administrator flag configuration");
      setFlags({ ...flags, [id]: "" });
      setNotice("Flag saved securely. It will not be shown again.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Flag could not be saved.");
    }
  };

  const upload = async (id: number, file: File | undefined) => {
    if (!file) return;
    try {
      await api.uploadChallengeAttachment(id, file);
      setNotice("Attachment uploaded to private storage.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Attachment upload failed.");
    }
  };

  const removeAttachment = async (challengeId: number, attachmentId: number) => {
    try {
      await api.deleteChallengeAttachment(challengeId, attachmentId);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Attachment could not be removed.");
    }
  };

  const addHint = async (event: FormEvent, challengeId: number) => {
    event.preventDefault();
    const formValue = hintForms[challengeId] ?? { title: "", body: "", order: "1" };
    try {
      await api.createHint(challengeId, { title: formValue.title, body: formValue.body, order: Number(formValue.order), released: false });
      setHintForms({ ...hintForms, [challengeId]: { title: "", body: "", order: formValue.order } });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hint could not be created.");
    }
  };

  const toggleHint = async (challengeId: number, hintId: number, released: boolean) => {
    try {
      await api.updateHint(challengeId, hintId, { released: !released });
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hint could not be updated.");
    }
  };

  return (
    <>
      <TopBar />
      <PageShell>
        <div className="section-head">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Challenges</h1>
          </div>
          <div className="field">
            <label htmlFor="challenge-event">Event</label>
            <select id="challenge-event" value={eventId} onChange={(e) => setEventId(e.target.value === "" ? "" : Number(e.target.value))}>
              <option value="">All events</option>
              {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {permissions.has("challenge.manage") && (
          <section className="section-block panel">
            <h2>Create draft challenge</h2>
            <form className="stack-form" onSubmit={create}>
              <div className="field-row">
                <div className="field"><label htmlFor="ch-title">Title</label><input id="ch-title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required /></div>
                <div className="field"><label htmlFor="ch-cat">Category</label><input id="ch-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} /></div>
                <div className="field"><label htmlFor="ch-diff">Difficulty</label><select id="ch-diff" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}>{["EASY", "MEDIUM", "HARD", "EXPERT"].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
              </div>
              <div className="field"><label htmlFor="ch-desc">Description</label><textarea id="ch-desc" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required /></div>
              <div className="field-row">
                <div className="field"><label htmlFor="ch-mode">Scoring</label><select id="ch-mode" value={form.points_mode} onChange={(e) => setForm({ ...form, points_mode: e.target.value })}><option value="FIXED">Fixed</option><option value="DYNAMIC">Dynamic logarithmic</option></select></div>
                {form.points_mode === "FIXED" ? <div className="field"><label htmlFor="ch-points">Points</label><input id="ch-points" type="number" value={form.fixed_points} onChange={(e) => setForm({ ...form, fixed_points: e.target.value })} /></div> : (
                  <>
                    <div className="field"><label htmlFor="ch-initial">Initial points</label><input id="ch-initial" type="number" value={form.initial_points} onChange={(e) => setForm({ ...form, initial_points: e.target.value })} /></div>
                    <div className="field"><label htmlFor="ch-min">Minimum</label><input id="ch-min" type="number" value={form.minimum_points} onChange={(e) => setForm({ ...form, minimum_points: e.target.value })} /></div>
                    <div className="field"><label htmlFor="ch-span">Decay span</label><input id="ch-span" type="number" value={form.decay_span} onChange={(e) => setForm({ ...form, decay_span: e.target.value })} /></div>
                  </>
                )}
                <div className="field"><label htmlFor="ch-hint-limit">Hint access limit (empty = unlimited)</label><input id="ch-hint-limit" type="number" min={0} value={form.hint_limit} onChange={(e) => setForm({ ...form, hint_limit: e.target.value })} /></div>
              </div>
              <button className="button" type="submit" disabled={eventId === ""}>Create challenge</button>
            </form>
          </section>
        )}
        <section className="section-block">
          <h2>Challenge list</h2>
          {challenges.length === 0 ? <p className="muted">No challenges yet.</p> : challenges.map((item) => (
            <article key={item.id} className="panel challenge-admin-card">
              <div className="section-head">
                <div>
                  <div className="title-row">
                    <h3>{item.title}</h3>
                    <span className={statusClass(item.state ?? "DRAFT")}>
                      {labelFor(challengeStateLabels, item.state)}
                    </span>
                  </div>
                  <p className="hint">
                    {item.category} · {labelFor(difficultyLabels, item.difficulty)} · {labelFor(pointsModeLabels, item.points_mode)} · current {item.current_points} pts · flag {item.flag_configured ? "configured" : "missing"}
                  </p>
                </div>
                {permissions.has("challenge.manage") && (
                  <div className="row-actions">
                    <button className="button button-secondary button-small" type="button" onClick={() => void updateState(item, item.state === "PUBLISHED" ? "DISABLED" : "PUBLISHED")}>{item.state === "PUBLISHED" ? "Disable" : "Publish"}</button>
                  </div>
                )}
              </div>
              <p className="prose">{item.description}</p>
              {permissions.has("challenge.flag") && (
                <div className="field-row">
                  <div className="field"><label htmlFor={`flag-${item.id}`}>Flag value (write-only)</label><input id={`flag-${item.id}`} value={flags[item.id] ?? ""} onChange={(e) => setFlags({ ...flags, [item.id]: e.target.value })} autoComplete="off" /></div>
                  <button className="button button-secondary button-small" type="button" onClick={() => void saveFlag(item.id)}>{item.flag_configured ? "Rotate flag" : "Save flag"}</button>
                </div>
              )}
              <h4>Attachments</h4>
              {(item.attachments ?? []).length === 0 ? (
                <p className="hint">No attachments.</p>
              ) : (
                <ul className="attachment-list">
                  {(item.attachments ?? []).map((file) => (
                    <li key={file.id} className="attachment-item">
                      <span>{file.filename} <span className="attachment-meta">({formatBytes(file.size)})</span></span>
                      {permissions.has("challenge.file") && (
                        <button className="link-button" type="button" onClick={() => void removeAttachment(item.id, file.id)}>Remove</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {permissions.has("challenge.file") && <div className="field"><label htmlFor={`file-${item.id}`}>Upload attachment (PDF, image, ZIP or text; max 20 MB)</label><input id={`file-${item.id}`} type="file" onChange={(e) => void upload(item.id, e.target.files?.[0])} /></div>}
              <h4>Hints</h4>
              {(item.hints ?? []).length === 0 ? (
                <p className="hint">No hints.</p>
              ) : (
                <ul className="attachment-list">
                  {(item.hints ?? []).map((hint) => (
                    <li key={hint.id} className="attachment-item">
                      <span>#{hint.order} {hint.title} <span className="attachment-meta">· {hint.released ? "Released" : "Draft"}</span></span>
                      {permissions.has("hint.manage") && (
                        <button className="link-button" type="button" onClick={() => void toggleHint(item.id, hint.id, Boolean(hint.released))}>{hint.released ? "Unpublish" : "Release"}</button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {permissions.has("hint.manage") && (
                <form className="field-row" onSubmit={(e) => void addHint(e, item.id)}>
                  <div className="field"><label htmlFor={`hint-order-${item.id}`}>Order</label><input id={`hint-order-${item.id}`} type="number" min={1} value={hintForms[item.id]?.order ?? "1"} onChange={(e) => setHintForms({ ...hintForms, [item.id]: { ...(hintForms[item.id] ?? { title: "", body: "" }), order: e.target.value } })} /></div>
                  <div className="field"><label htmlFor={`hint-title-${item.id}`}>Hint title</label><input id={`hint-title-${item.id}`} value={hintForms[item.id]?.title ?? ""} onChange={(e) => setHintForms({ ...hintForms, [item.id]: { ...(hintForms[item.id] ?? { body: "", order: "1" }), title: e.target.value } })} /></div>
                  <div className="field"><label htmlFor={`hint-body-${item.id}`}>Hint text</label><input id={`hint-body-${item.id}`} value={hintForms[item.id]?.body ?? ""} onChange={(e) => setHintForms({ ...hintForms, [item.id]: { ...(hintForms[item.id] ?? { title: "", order: "1" }), body: e.target.value } })} /></div>
                  <button className="button button-secondary button-small" type="submit">Add draft hint</button>
                </form>
              )}
            </article>
          ))}
        </section>
      </PageShell>
    </>
  );
}
