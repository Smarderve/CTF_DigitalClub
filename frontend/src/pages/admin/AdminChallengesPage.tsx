import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import flagIcon from "@iconify-icons/lucide/flag";
import { api, ApiError } from "../../api/client";
import type { AdminChallengeActivity, AdminEvent, ChallengeItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { CategoryGlyph } from "../../components/DashboardArt";
import { OFFICIAL_CHALLENGE_CATEGORIES } from "../../challengeCategories";
import {
  challengeStateLabels,
  difficultyLabels,
  formatBytes,
  formatDateTime,
  fromDateTimeLocal,
  labelFor,
  pointsModeLabels,
  statusClass,
  toDateTimeLocal,
} from "../../format";

export default function AdminChallengesPage() {
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [eventId, setEventId] = useState<number | "">("");
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [categories, setCategories] = useState<Array<{ slug: string; name: string; description: string; order?: number }>>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get("category") ?? "ALL");
  const [stateFilter, setStateFilter] = useState(() => searchParams.get("state") ?? "ALL");
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [form, setForm] = useState({ title: "", category: "web", difficulty: "EASY", description: "", points_mode: "FIXED", fixed_points: "100", first_blood_bonus_points: "25", initial_points: "500", minimum_points: "100", decay_span: "20", hint_limit: "" });
  const [flags, setFlags] = useState<Record<number, string>>({});
  const [edits, setEdits] = useState<Record<number, { title: string; category: string; difficulty: string; description: string; fixed_points: string; first_blood_bonus_points: string; state: string; lock_at: string }>>({});
  const [hintForms, setHintForms] = useState<Record<number, { title: string; body: string; order: string }>>({});
  const [activity, setActivity] = useState<Record<number, AdminChallengeActivity>>({});

  const load = useCallback(async (targetId?: number | "") => {
    try {
      const selected = targetId ?? eventId;
      const data = await api.getAdminChallenges(
        typeof selected === "number" ? selected : undefined,
        { category: categoryFilter, state: stateFilter, search },
      );
      setChallenges(data.results);
      setEdits(
        Object.fromEntries(
          data.results.map((item) => [
            item.id,
            {
              title: item.title,
              category:
                item.category_slug ??
                OFFICIAL_CHALLENGE_CATEGORIES.find((category) => category.name === item.category)?.slug ??
                "",
              difficulty: item.difficulty,
              description: item.description ?? "",
              fixed_points: String(item.fixed_points ?? item.current_points ?? 100),
              first_blood_bonus_points:
                item.first_blood_bonus_points === null || item.first_blood_bonus_points === undefined
                  ? ""
                  : String(item.first_blood_bonus_points),
              state: item.state ?? "DRAFT",
              lock_at: toDateTimeLocal(item.lock_at),
            },
          ]),
        ),
      );
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenges could not be loaded.");
    }
  }, [eventId, categoryFilter, stateFilter, search]);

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
    const loadCategories = async () => {
      try {
        const data = await api.getAdminChallengeCategories();
        if (!cancelled) {
          setCategories(
            data.results.map((item) => ({
              slug: item.slug ?? OFFICIAL_CHALLENGE_CATEGORIES.find((category) => category.name === item.name)?.slug ?? "",
              name: item.name,
              description: item.description,
              order: item.order,
            })).filter((item) => item.slug !== ""),
          );
        }
      } catch {
        // Category list falls back to the official eight.
      }
    };
    void loadEvents();
    void loadCategories();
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
        first_blood_bonus_points:
          form.first_blood_bonus_points === "" ? null : Number(form.first_blood_bonus_points),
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

  const saveEdit = async (event: FormEvent, id: number) => {
    event.preventDefault();
    const values = edits[id];
    if (!values) return;
    try {
      await api.updateChallenge(id, {
        title: values.title,
        ...(values.category ? { category: values.category } : {}),
        difficulty: values.difficulty,
        description: values.description,
        fixed_points: Number(values.fixed_points),
        first_blood_bonus_points:
          values.first_blood_bonus_points === "" ? null : Number(values.first_blood_bonus_points),
        lock_at: fromDateTimeLocal(values.lock_at),
      });
      setNotice("Challenge updated.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be updated.");
    }
  };

  const loadActivity = async (id: number) => {
    try {
      const data = await api.getAdminChallengeActivity(id);
      setActivity({ ...activity, [id]: data });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge activity could not be loaded.");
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

  const lockNow = async (challenge: ChallengeItem) => {
    try {
      await api.lockChallenge(challenge.id);
      setNotice(`Challenge ${challenge.title} locked. Participants were notified.`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be locked.");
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

  const categoryChoices = categories.length > 0 ? categories : OFFICIAL_CHALLENGE_CATEGORIES;
  const groupedChallenges = useMemo(() => {
    const order = new Map(categoryChoices.map((item, index) => [item.name, item.order ?? index]));
    const groups = new Map<string, ChallengeItem[]>();
    for (const item of challenges) {
      const rows = groups.get(item.category) ?? [];
      rows.push(item);
      groups.set(item.category, rows);
    }
    return Array.from(groups.entries()).sort(
      (a, b) => (order.get(a[0]) ?? 999) - (order.get(b[0]) ?? 999) || a[0].localeCompare(b[0]),
    );
  }, [challenges, categoryChoices]);

  const applyCategoryFilter = (value: string) => {
    setCategoryFilter(value);
    const next = new URLSearchParams(searchParams);
    if (value === "ALL") next.delete("category");
    else next.set("category", value);
    setSearchParams(next, { replace: true });
  };
  const applyStateFilter = (value: string) => {
    setStateFilter(value);
    const next = new URLSearchParams(searchParams);
    if (value === "ALL") next.delete("state");
    else next.set("state", value);
    setSearchParams(next, { replace: true });
  };

  return (
    <>
      <div className="admin-page">
        <div className="section-head" data-tour="admin-challenges">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>
              <Icon icon={flagIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
              Challenges
            </h1>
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
                <div className="field"><label htmlFor="ch-cat">Category</label><select id="ch-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{categoryChoices.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select></div>
                <div className="field"><label htmlFor="ch-diff">Difficulty</label><select id="ch-diff" value={form.difficulty} onChange={(e) => setForm({ ...form, difficulty: e.target.value })}>{["EASY", "MEDIUM", "HARD", "INSANE"].map((value) => <option key={value} value={value}>{labelFor(difficultyLabels, value)}</option>)}</select></div>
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
                <div className="field"><label htmlFor="ch-fb">First Blood bonus</label><input id="ch-fb" type="number" min={0} value={form.first_blood_bonus_points} onChange={(e) => setForm({ ...form, first_blood_bonus_points: e.target.value })} /></div>
                <div className="field"><label htmlFor="ch-hint-limit">Hint access limit (empty = unlimited)</label><input id="ch-hint-limit" type="number" min={0} value={form.hint_limit} onChange={(e) => setForm({ ...form, hint_limit: e.target.value })} /></div>
              </div>
              <button className="button" type="submit" disabled={eventId === ""}>Create challenge</button>
            </form>
          </section>
        )}
        <section className="section-block">
          <h2>Challenge list</h2>
          <div className="ctf-challenge-toolbar" aria-label="Challenge filters">
            <input
              aria-label="Search challenges"
              placeholder="Search challenges"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select aria-label="Filter by category" value={categoryFilter} onChange={(e) => applyCategoryFilter(e.target.value)}>
              <option value="ALL">All categories</option>
              {categoryChoices.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
            </select>
            <select aria-label="Filter by state" value={stateFilter} onChange={(e) => applyStateFilter(e.target.value)}>
              <option value="ALL">All states</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="DISABLED">Disabled</option>
            </select>
          </div>
          {challenges.length === 0 ? <p className="muted">No challenges match these filters.</p> : groupedChallenges.map(([categoryName, items]) => (
            <section key={categoryName} className="challenge-admin-group">
              <h3 className="challenge-admin-group-title">
                <CategoryGlyph category={categoryName} size={18} /> {categoryName}
                <span className="muted"> · {items.length} challenge{items.length === 1 ? "" : "s"}</span>
              </h3>
              {items.map((item) => (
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
                    {item.category} · {labelFor(difficultyLabels, item.difficulty)} · {labelFor(pointsModeLabels, item.points_mode)} · current {item.current_points} pts · First Blood bonus {item.effective_first_blood_bonus_points ?? item.first_blood_bonus_points ?? 0} pts · {item.solve_count ?? 0} solves · {item.attempt_count ?? 0} attempts · flag {item.flag_configured ? "configured" : "missing"}
                    {item.first_blood_username ? ` · First Blood @${item.first_blood_username}` : " · First Blood open"}
                    {item.is_locked
                      ? ` · Locked${item.locked_at ? ` ${formatDateTime(item.locked_at)}` : ""}`
                      : item.lock_at
                        ? ` · Lock scheduled ${formatDateTime(item.lock_at)}`
                        : ""}
                  </p>
                </div>
                {permissions.has("challenge.manage") && (
                  <div className="row-actions">
                    <button className="button button-secondary button-small" type="button" onClick={() => void updateState(item, item.state === "PUBLISHED" ? "DISABLED" : "PUBLISHED")}>{item.state === "PUBLISHED" ? "Disable" : "Publish"}</button>
                    {item.state === "PUBLISHED" && !item.is_locked && (
                      <button className="button button-secondary button-small" type="button" onClick={() => void lockNow(item)}>Lock now</button>
                    )}
                  </div>
                )}
              </div>
              <p className="prose">{item.description}</p>
              {permissions.has("challenge.manage") && edits[item.id] && (
                <details className="admin-challenge-edit">
                  <summary>Edit challenge details and scoring</summary>
                  <form className="stack-form" onSubmit={(e) => void saveEdit(e, item.id)}>
                    <div className="field-row">
                      <div className="field"><label htmlFor={`edit-title-${item.id}`}>Title</label><input id={`edit-title-${item.id}`} value={edits[item.id].title} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], title: e.target.value } })} required /></div>
                      <div className="field"><label htmlFor={`edit-cat-${item.id}`}>Category</label><select id={`edit-cat-${item.id}`} value={edits[item.id].category} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], category: e.target.value } })}>{categoryChoices.some((c) => c.slug === edits[item.id].category) ? null : <option value="">Select an official category</option>}{categoryChoices.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>{categoryChoices.some((c) => c.name === item.category) ? null : <small className="hint">Legacy category “{item.category}” is not official. Select an official category to reassign this challenge.</small>}</div>
                      <div className="field"><label htmlFor={`edit-diff-${item.id}`}>Difficulty</label><select id={`edit-diff-${item.id}`} value={edits[item.id].difficulty} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], difficulty: e.target.value } })}>{["EASY", "MEDIUM", "HARD", "INSANE", "EXPERT"].map((value) => <option key={value} value={value}>{labelFor(difficultyLabels, value)}</option>)}</select></div>
                    </div>
                    <div className="field"><label htmlFor={`edit-desc-${item.id}`}>Description</label><textarea id={`edit-desc-${item.id}`} value={edits[item.id].description} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], description: e.target.value } })} required /></div>
                    <div className="field-row">
                      <div className="field"><label htmlFor={`edit-points-${item.id}`}>Base points</label><input id={`edit-points-${item.id}`} type="number" min={1} value={edits[item.id].fixed_points} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], fixed_points: e.target.value } })} /></div>
                      <div className="field"><label htmlFor={`edit-fb-${item.id}`}>First Blood bonus (empty = event default)</label><input id={`edit-fb-${item.id}`} type="number" min={0} value={edits[item.id].first_blood_bonus_points} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], first_blood_bonus_points: e.target.value } })} /></div>
                      <div className="field"><label htmlFor={`edit-lock-${item.id}`}>Scheduled lock (optional)</label><input id={`edit-lock-${item.id}`} type="datetime-local" value={edits[item.id].lock_at} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], lock_at: e.target.value } })} /><small className="hint">Only challenges with an explicit lock schedule become unavailable at that time.</small></div>
                    </div>
                    <button className="button button-small" type="submit">Save changes</button>
                    <p className="hint">Points changes affect future solves only. Existing ledger entries stay unchanged.</p>
                  </form>
                </details>
              )}
              <div className="row-actions">
                <button className="button button-secondary button-small" type="button" onClick={() => setPreviewId(previewId === item.id ? null : item.id)}>{previewId === item.id ? "Hide preview" : "Preview"}</button>
                <button className="button button-secondary button-small" type="button" onClick={() => void loadActivity(item.id)}>View solve activity</button>
              </div>
              {previewId === item.id && (
                <div className="admin-challenge-preview panel">
                  <h4>Participant preview: {item.title}</h4>
                  <p className="hint">{item.category} · {labelFor(difficultyLabels, item.difficulty)} · {item.current_points ?? item.fixed_points ?? 0} pts</p>
                  <p className="prose">{item.description}</p>
                  <p className="hint">Flag: hidden from participants · Hints: {(item.hints ?? []).length} · Attachments: {(item.attachments ?? []).length}</p>
                </div>
              )}
              {activity[item.id] && (
                <div className="admin-challenge-activity">
                  <p className="hint">
                    Submissions: {activity[item.id].submission_counts.total} total · {activity[item.id].submission_counts.correct} correct · {activity[item.id].submission_counts.incorrect} incorrect · {activity[item.id].submission_counts.duplicate} duplicate
                  </p>
                  {activity[item.id].first_blood.username && (
                    <p className="hint">First Blood: @{activity[item.id].first_blood.username} · {activity[item.id].first_blood.at}</p>
                  )}
                  {activity[item.id].solvers.length === 0 ? <p className="hint">No successful solvers yet.</p> : (
                    <ul className="attachment-list">
                      {activity[item.id].solvers.map((solve) => (
                        <li key={`${solve.username}-${solve.solved_at}`} className="attachment-item">
                          <span>@{solve.username}{solve.first_blood ? " (First Blood)" : ""} · {solve.university ?? "—"} · {solve.points} pts · {solve.time_spent_seconds == null ? "timer not started" : `${Math.floor(solve.time_spent_seconds / 60)}m ${solve.time_spent_seconds % 60}s`} · {solve.solved_at}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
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
          ))}
        </section>
      </div>
    </>
  );
}
