import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import flagIcon from "@iconify-icons/lucide/flag";
import { api, ApiError } from "../../api/client";
import type {
  AdminChallengeActivity,
  AdminChallengeHistoryEntry,
  AdminEvent,
  ChallengeItem,
} from "../../api/types";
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

const DIFFICULTIES = ["EASY", "MEDIUM", "HARD", "INSANE", "EXPERT"];

const DEFAULT_BLOCK_REASONS = [
  { key: "incorrect_content", label: "Incorrect challenge content" },
  { key: "broken_attachment", label: "Broken attachment" },
  { key: "incorrect_flag", label: "Incorrect flag" },
  { key: "security_issue", label: "Security issue" },
  { key: "under_review", label: "Challenge under review" },
  { key: "other", label: "Other" },
];

const DEFAULT_HISTORY_FILTERS = [
  { key: "ALL", label: "All activity" },
  { key: "BLOCKED", label: "Blocked challenges" },
  { key: "UNBLOCKED", label: "Unblocked challenges" },
  { key: "CREATED", label: "Newly uploaded challenges" },
  { key: "EDITED", label: "Edited or repaired challenges" },
  { key: "REPLACED", label: "Replaced challenges" },
  { key: "PUBLISHED", label: "Published challenges" },
];

function emptyCreateForm() {
  return {
    title: "",
    category: "web",
    difficulty: "EASY",
    description: "",
    points_mode: "FIXED",
    fixed_points: "100",
    first_blood_bonus_points: "25",
    initial_points: "500",
    minimum_points: "100",
    decay_span: "20",
    hint_limit: "",
    flag: "",
    state: "DRAFT",
  };
}

function editFormFor(item: ChallengeItem) {
  return {
    title: item.title,
    category:
      item.category_slug ??
      OFFICIAL_CHALLENGE_CATEGORIES.find((category) => category.name === item.category)?.slug ??
      "",
    difficulty: item.difficulty,
    description: item.description ?? "",
    points_mode: item.points_mode ?? "FIXED",
    fixed_points: String(item.fixed_points ?? item.current_points ?? 100),
    first_blood_bonus_points:
      item.first_blood_bonus_points === null || item.first_blood_bonus_points === undefined
        ? ""
        : String(item.first_blood_bonus_points),
    initial_points: String(item.initial_points ?? 500),
    minimum_points: String(item.minimum_points ?? 100),
    decay_span: String(item.decay_span ?? 50),
    hint_limit:
      item.hint_limit === null || item.hint_limit === undefined ? "" : String(item.hint_limit),
    lock_at: toDateTimeLocal(item.lock_at),
    flag: "",
    reason: "",
  };
}

function replaceFormFor(item: ChallengeItem) {
  return {
    title: item.title,
    description: item.description ?? "",
    category:
      item.category_slug ??
      OFFICIAL_CHALLENGE_CATEGORIES.find((category) => category.name === item.category)?.slug ??
      "web",
    difficulty: item.difficulty,
    fixed_points: String(item.fixed_points ?? item.current_points ?? 100),
    flag: "",
    state: item.state === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
    reason: "",
  };
}

export default function AdminChallengesPage() {
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const canManage = permissions.has("challenge.manage");
  const [searchParams, setSearchParams] = useSearchParams();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [eventId, setEventId] = useState<number | "">("");
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [categories, setCategories] = useState<Array<{ slug: string; name: string; description: string; order?: number }>>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState(() => searchParams.get("category") ?? "ALL");
  const [stateFilter, setStateFilter] = useState(() => searchParams.get("state") ?? "ALL");
  const [difficultyFilter, setDifficultyFilter] = useState("ALL");
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [createForm, setCreateForm] = useState(emptyCreateForm);
  const [createFile, setCreateFile] = useState<File | null>(null);
  const [flags, setFlags] = useState<Record<number, string>>({});
  const [edits, setEdits] = useState<Record<number, ReturnType<typeof editFormFor>>>({});
  const [hintForms, setHintForms] = useState<Record<number, { title: string; body: string; order: string }>>({});
  const [activity, setActivity] = useState<Record<number, AdminChallengeActivity>>({});
  const [blockPanelId, setBlockPanelId] = useState<number | null>(null);
  const [blockReason, setBlockReason] = useState("incorrect_content");
  const [blockNote, setBlockNote] = useState("");
  const [replaceId, setReplaceId] = useState<number | null>(null);
  const [replaceForm, setReplaceForm] = useState(() => replaceFormFor({ id: 0, title: "", category: "", difficulty: "EASY" }));
  const [replaceFile, setReplaceFile] = useState<File | null>(null);
  const [replaceReviewed, setReplaceReviewed] = useState(false);
  const [history, setHistory] = useState<AdminChallengeHistoryEntry[]>([]);
  const [historyFilters, setHistoryFilters] = useState(DEFAULT_HISTORY_FILTERS);
  const [historyFilter, setHistoryFilter] = useState("ALL");
  const [historySearch, setHistorySearch] = useState("");

  const load = useCallback(async (targetId?: number | "") => {
    try {
      const selected = targetId ?? eventId;
      const data = await api.getAdminChallenges(
        typeof selected === "number" ? selected : undefined,
        { category: categoryFilter, state: stateFilter, difficulty: difficultyFilter, search },
      );
      setChallenges(data.results);
      setEdits(Object.fromEntries(data.results.map((item) => [item.id, editFormFor(item)])));
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenges could not be loaded.");
    }
  }, [eventId, categoryFilter, stateFilter, difficultyFilter, search]);

  const loadHistory = useCallback(async () => {
    try {
      const data = await api.getAdminChallengeHistory({
        filter: historyFilter,
        event: typeof eventId === "number" ? eventId : undefined,
        search: historySearch || undefined,
      });
      setHistory(data.results);
      if (data.filters?.length) setHistoryFilters(data.filters);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge history could not be loaded.");
    }
  }, [eventId, historyFilter, historySearch]);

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

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (eventId === "") return;
    try {
      const created = await api.createChallenge({
        event_id: eventId,
        ...createForm,
        ...(createForm.flag ? { flag: createForm.flag } : {}),
        fixed_points: Number(createForm.fixed_points),
        first_blood_bonus_points:
          createForm.first_blood_bonus_points === "" ? null : Number(createForm.first_blood_bonus_points),
        initial_points: Number(createForm.initial_points),
        minimum_points: Number(createForm.minimum_points),
        decay_span: Number(createForm.decay_span),
        hint_limit: createForm.hint_limit === "" ? null : Number(createForm.hint_limit),
      });
      if (createFile && created?.id) {
        await api.uploadChallengeAttachment(created.id, createFile);
        setCreateFile(null);
      }
      setCreateForm({ ...emptyCreateForm(), category: createForm.category, difficulty: createForm.difficulty });
      setNotice(
        createForm.state === "PUBLISHED"
          ? "Challenge uploaded and published."
          : "Challenge uploaded as a draft. Configure its flag, then publish it.",
      );
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be created.");
    }
  };

  const saveRepair = async (event: FormEvent, id: number) => {
    event.preventDefault();
    const values = edits[id];
    if (!values) return;
    try {
      await api.repairChallenge(id, {
        title: values.title,
        ...(values.category ? { category: values.category } : {}),
        difficulty: values.difficulty,
        description: values.description,
        points_mode: values.points_mode,
        fixed_points: Number(values.fixed_points),
        first_blood_bonus_points:
          values.first_blood_bonus_points === "" ? null : Number(values.first_blood_bonus_points),
        initial_points: Number(values.initial_points),
        minimum_points: Number(values.minimum_points),
        decay_span: Number(values.decay_span),
        hint_limit: values.hint_limit === "" ? null : Number(values.hint_limit),
        lock_at: fromDateTimeLocal(values.lock_at),
        ...(values.flag ? { flag: values.flag } : {}),
        reason: values.reason,
      });
      setNotice("Challenge repaired. The change was recorded in the challenge history.");
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be repaired.");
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
      setNotice(`Challenge ${challenge.title} is now ${labelFor(challengeStateLabels, state)}.`);
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be updated.");
    }
  };

  const lockNow = async (challenge: ChallengeItem) => {
    try {
      await api.lockChallenge(challenge.id);
      setNotice(`Challenge ${challenge.title} locked. Participants were notified.`);
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be locked.");
    }
  };

  const openBlockPanel = (challenge: ChallengeItem) => {
    setBlockPanelId(challenge.id);
    setBlockReason("incorrect_content");
    setBlockNote("");
  };

  const confirmBlock = async (challenge: ChallengeItem) => {
    const label = (blockReasons.find((item) => item.key === blockReason)?.label ?? "Other").trim();
    const note = blockNote.trim();
    const reason = note ? `${label}: ${note}` : label;
    try {
      await api.blockChallenge(challenge.id, reason);
      setBlockPanelId(null);
      setNotice(`Challenge ${challenge.title} blocked. Competitors can no longer see or access it.`);
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be blocked.");
    }
  };

  const unblockNow = async (challenge: ChallengeItem) => {
    try {
      await api.unblockChallenge(challenge.id);
      setNotice(`Challenge ${challenge.title} unblocked and restored to its previous state.`);
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be unblocked.");
    }
  };

  const openReplacePanel = (challenge: ChallengeItem) => {
    setReplaceId(challenge.id);
    setReplaceForm(replaceFormFor(challenge));
    setReplaceFile(null);
    setReplaceReviewed(false);
  };

  const reviewReplace = (event: FormEvent) => {
    event.preventDefault();
    setReplaceReviewed(true);
  };

  const confirmReplace = async (challenge: ChallengeItem) => {
    try {
      const result = await api.replaceChallenge(challenge.id, {
        title: replaceForm.title,
        description: replaceForm.description,
        category: replaceForm.category,
        difficulty: replaceForm.difficulty,
        fixed_points: Number(replaceForm.fixed_points),
        ...(replaceForm.flag ? { flag: replaceForm.flag } : {}),
        state: replaceForm.state,
        reason: replaceForm.reason,
      });
      if (replaceFile && result.challenge?.id) {
        await api.uploadChallengeAttachment(result.challenge.id, replaceFile);
        setReplaceFile(null);
      }
      setReplaceId(null);
      setReplaceReviewed(false);
      setNotice(
        result.mode === "new_record"
          ? `Replacement created as challenge #${result.challenge.id}. The old challenge was archived and historical scores were kept.`
          : `Challenge replaced in place. The challenge ID #${result.challenge.id} was kept.`,
      );
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Challenge could not be replaced.");
    }
  };

  const saveFlag = async (id: number) => {
    if (!flags[id]) return;
    try {
      await api.setChallengeFlag(id, flags[id], "Administrator flag configuration");
      setFlags({ ...flags, [id]: "" });
      setNotice("Flag saved securely. It will not be shown again.");
      await load();
      await loadHistory();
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
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Attachment upload failed.");
    }
  };

  const removeAttachment = async (challengeId: number, attachmentId: number) => {
    try {
      await api.deleteChallengeAttachment(challengeId, attachmentId);
      await load();
      await loadHistory();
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
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hint could not be created.");
    }
  };

  const toggleHint = async (challengeId: number, hintId: number, released: boolean) => {
    try {
      await api.updateHint(challengeId, hintId, { released: !released });
      await load();
      await loadHistory();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hint could not be updated.");
    }
  };

  const categoryChoices = categories.length > 0 ? categories : OFFICIAL_CHALLENGE_CATEGORIES;
  const blockReasons = DEFAULT_BLOCK_REASONS;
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

  const historyChanges = (entry: AdminChallengeHistoryEntry) => {
    const after = entry.after ?? {};
    const changed = Array.isArray(after.changed_fields) ? (after.changed_fields as string[]) : [];
    if (changed.length > 0) return `Changed: ${changed.join(", ")}`;
    if (after.replacement_id) {
      return `Replaced by #${String(after.replacement_id)} ${String(after.replacement_title ?? "")} (old challenge archived)`;
    }
    if (after.blocked_from_state) return `Previous state: ${labelFor(challengeStateLabels, String(after.blocked_from_state))}`;
    if (after.state) return `State: ${labelFor(challengeStateLabels, String(after.state))}`;
    if (after.filename) return `Attachment: ${String(after.filename)}`;
    if (after.hint_title) return `Hint: ${String(after.hint_title)}`;
    return "—";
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
        {canManage && (
          <section className="section-block panel">
            <h2>Upload new challenge</h2>
            <form className="stack-form" onSubmit={create}>
              <div className="field-row">
                <div className="field"><label htmlFor="ch-title">Title</label><input id="ch-title" value={createForm.title} onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })} required /></div>
                <div className="field"><label htmlFor="ch-cat">Category</label><select id="ch-cat" value={createForm.category} onChange={(e) => setCreateForm({ ...createForm, category: e.target.value })}>{categoryChoices.map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}</select></div>
                <div className="field"><label htmlFor="ch-diff">Difficulty</label><select id="ch-diff" value={createForm.difficulty} onChange={(e) => setCreateForm({ ...createForm, difficulty: e.target.value })}>{DIFFICULTIES.map((value) => <option key={value} value={value}>{labelFor(difficultyLabels, value)}</option>)}</select></div>
              </div>
              <div className="field"><label htmlFor="ch-desc">Description</label><textarea id="ch-desc" value={createForm.description} onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })} required /></div>
              <div className="field-row">
                <div className="field"><label htmlFor="ch-mode">Scoring</label><select id="ch-mode" value={createForm.points_mode} onChange={(e) => setCreateForm({ ...createForm, points_mode: e.target.value })}><option value="FIXED">Fixed</option><option value="DYNAMIC">Dynamic logarithmic</option></select></div>
                {createForm.points_mode === "FIXED" ? (
                  <div className="field"><label htmlFor="ch-points">Points</label><input id="ch-points" type="number" value={createForm.fixed_points} onChange={(e) => setCreateForm({ ...createForm, fixed_points: e.target.value })} /></div>
                ) : (
                  <>
                    <div className="field"><label htmlFor="ch-initial">Initial points</label><input id="ch-initial" type="number" value={createForm.initial_points} onChange={(e) => setCreateForm({ ...createForm, initial_points: e.target.value })} /></div>
                    <div className="field"><label htmlFor="ch-min">Minimum</label><input id="ch-min" type="number" value={createForm.minimum_points} onChange={(e) => setCreateForm({ ...createForm, minimum_points: e.target.value })} /></div>
                    <div className="field"><label htmlFor="ch-span">Decay span</label><input id="ch-span" type="number" value={createForm.decay_span} onChange={(e) => setCreateForm({ ...createForm, decay_span: e.target.value })} /></div>
                  </>
                )}
                <div className="field"><label htmlFor="ch-fb">First Blood bonus</label><input id="ch-fb" type="number" min={0} value={createForm.first_blood_bonus_points} onChange={(e) => setCreateForm({ ...createForm, first_blood_bonus_points: e.target.value })} /></div>
                <div className="field"><label htmlFor="ch-hint-limit">Hint access limit (empty = unlimited)</label><input id="ch-hint-limit" type="number" min={0} value={createForm.hint_limit} onChange={(e) => setCreateForm({ ...createForm, hint_limit: e.target.value })} /></div>
              </div>
              <div className="field-row">
                {permissions.has("challenge.flag") && (
                  <div className="field"><label htmlFor="ch-flag">Flag (write-only)</label><input id="ch-flag" value={createForm.flag} onChange={(e) => setCreateForm({ ...createForm, flag: e.target.value })} autoComplete="off" placeholder="Required before publishing" /></div>
                )}
                <div className="field"><label htmlFor="ch-state">Publication status</label><select id="ch-state" value={createForm.state} onChange={(e) => setCreateForm({ ...createForm, state: e.target.value })}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option></select></div>
                {permissions.has("challenge.file") && (
                  <div className="field"><label htmlFor="ch-file">Challenge attachment (optional)</label><input id="ch-file" type="file" onChange={(e) => setCreateFile(e.target.files?.[0] ?? null)} /></div>
                )}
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
            <select aria-label="Filter by difficulty" value={difficultyFilter} onChange={(e) => setDifficultyFilter(e.target.value)}>
              <option value="ALL">All difficulties</option>
              {DIFFICULTIES.map((value) => <option key={value} value={value}>{labelFor(difficultyLabels, value)}</option>)}
            </select>
            <select aria-label="Filter by state" value={stateFilter} onChange={(e) => applyStateFilter(e.target.value)}>
              <option value="ALL">All states</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="BLOCKED">Blocked</option>
              <option value="DISABLED">Disabled</option>
            </select>
          </div>
          {challenges.length === 0 ? <p className="muted">No challenges match these filters.</p> : groupedChallenges.map(([categoryName, items]) => (
            <section key={categoryName} className="challenge-admin-group">
              <h3 className="challenge-admin-group-title">
                <CategoryGlyph category={categoryName} size={18} /> {categoryName}
                <span className="muted"> · {items.length} challenge{items.length === 1 ? "" : "s"}</span>
              </h3>
              {items.map((item) => {
                const isBlocked = item.state === "BLOCKED" || item.is_blocked;
                const canBlock = canManage && (item.state === "PUBLISHED" || item.state === "DRAFT");
                return (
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
                          {item.replaces_id ? ` · Replaces challenge #${item.replaces_id}` : ""}
                          {item.replaced_by_id ? ` · Replaced by challenge #${item.replaced_by_id}` : ""}
                          {item.is_locked
                            ? ` · Locked${item.locked_at ? ` ${formatDateTime(item.locked_at)}` : ""}`
                            : item.lock_at
                              ? ` · Lock scheduled ${formatDateTime(item.lock_at)}`
                              : ""}
                        </p>
                        {isBlocked && (
                          <p className="alert alert-error" role="note">
                            Blocked{item.blocked_at ? ` ${formatDateTime(item.blocked_at)}` : ""}
                            {item.blocked_by_username ? ` by @${item.blocked_by_username}` : ""}
                            {item.block_reason ? ` · Reason: ${item.block_reason}` : ""}
                            {item.blocked_from_state ? ` · Restores to ${labelFor(challengeStateLabels, item.blocked_from_state)}` : ""}
                          </p>
                        )}
                      </div>
                      {canManage && (
                        <div className="row-actions">
                          {isBlocked ? (
                            <button className="button button-secondary button-small" type="button" onClick={() => void unblockNow(item)}>Unblock challenge</button>
                          ) : (
                            <button className="button button-secondary button-small" type="button" onClick={() => void updateState(item, item.state === "PUBLISHED" ? "DISABLED" : "PUBLISHED")}>{item.state === "PUBLISHED" ? "Disable" : "Publish"}</button>
                          )}
                          <details className="admin-challenge-edit">
                            <summary>More actions</summary>
                            <div className="row-actions" style={{ marginTop: 8 }}>
                              {canBlock && (
                                <button className="button button-secondary button-small" type="button" onClick={() => openBlockPanel(item)}>Block challenge</button>
                              )}
                              {item.state === "PUBLISHED" && !item.is_locked && (
                                <button className="button button-secondary button-small" type="button" onClick={() => void lockNow(item)}>Lock now</button>
                              )}
                              <button className="button button-secondary button-small" type="button" onClick={() => openReplacePanel(item)}>Replace challenge</button>
                            </div>
                          </details>
                        </div>
                      )}
                    </div>
                    <p className="prose">{item.description}</p>
                    {canManage && blockPanelId === item.id && (
                      <div className="panel admin-challenge-preview" role="dialog" aria-label={`Block ${item.title}`}>
                        <h4>Block challenge: {item.title}</h4>
                        <p className="hint">Blocking immediately hides this challenge and its files from competitors. Existing submissions and scores stay unchanged.</p>
                        <div className="field-row">
                          <div className="field">
                            <label htmlFor={`block-reason-${item.id}`}>Reason</label>
                            <select id={`block-reason-${item.id}`} value={blockReason} onChange={(e) => setBlockReason(e.target.value)}>
                              {blockReasons.map((reason) => <option key={reason.key} value={reason.key}>{reason.label}</option>)}
                            </select>
                          </div>
                          <div className="field">
                            <label htmlFor={`block-note-${item.id}`}>Notes (optional)</label>
                            <input id={`block-note-${item.id}`} value={blockNote} onChange={(e) => setBlockNote(e.target.value)} />
                          </div>
                        </div>
                        <div className="row-actions">
                          <button className="button button-small" type="button" onClick={() => void confirmBlock(item)}>Confirm block</button>
                          <button className="button button-secondary button-small" type="button" onClick={() => setBlockPanelId(null)}>Cancel</button>
                        </div>
                      </div>
                    )}
                    {canManage && replaceId === item.id && (
                      <div className="panel admin-challenge-preview" role="dialog" aria-label={`Replace ${item.title}`}>
                        <h4>Replace challenge: {item.title}</h4>
                        <form className="stack-form" onSubmit={reviewReplace}>
                          <div className="field-row">
                            <div className="field"><label htmlFor={`rep-title-${item.id}`}>Replacement title</label><input id={`rep-title-${item.id}`} value={replaceForm.title} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, title: e.target.value }); }} required /></div>
                            <div className="field"><label htmlFor={`rep-cat-${item.id}`}>Category</label><select id={`rep-cat-${item.id}`} value={replaceForm.category} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, category: e.target.value }); }}>{categoryChoices.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select></div>
                            <div className="field"><label htmlFor={`rep-diff-${item.id}`}>Difficulty</label><select id={`rep-diff-${item.id}`} value={replaceForm.difficulty} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, difficulty: e.target.value }); }}>{DIFFICULTIES.map((value) => <option key={value} value={value}>{labelFor(difficultyLabels, value)}</option>)}</select></div>
                          </div>
                          <div className="field"><label htmlFor={`rep-desc-${item.id}`}>Description</label><textarea id={`rep-desc-${item.id}`} value={replaceForm.description} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, description: e.target.value }); }} required /></div>
                          <div className="field-row">
                            <div className="field"><label htmlFor={`rep-points-${item.id}`}>Points</label><input id={`rep-points-${item.id}`} type="number" min={1} value={replaceForm.fixed_points} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, fixed_points: e.target.value }); }} /></div>
                            {permissions.has("challenge.flag") && (
                              <div className="field"><label htmlFor={`rep-flag-${item.id}`}>New flag (write-only)</label><input id={`rep-flag-${item.id}`} value={replaceForm.flag} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, flag: e.target.value }); }} autoComplete="off" placeholder="Required when publishing" /></div>
                            )}
                            <div className="field"><label htmlFor={`rep-state-${item.id}`}>Publication status</label><select id={`rep-state-${item.id}`} value={replaceForm.state} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, state: e.target.value }); }}><option value="DRAFT">Draft</option><option value="PUBLISHED">Published</option></select></div>
                          </div>
                          <div className="field-row">
                            <div className="field"><label htmlFor={`rep-reason-${item.id}`}>Reason for replacement</label><input id={`rep-reason-${item.id}`} value={replaceForm.reason} onChange={(e) => { setReplaceReviewed(false); setReplaceForm({ ...replaceForm, reason: e.target.value }); }} /></div>
                            {permissions.has("challenge.file") && (
                              <div className="field"><label htmlFor={`rep-file-${item.id}`}>Replacement attachment (optional)</label><input id={`rep-file-${item.id}`} type="file" onChange={(e) => setReplaceFile(e.target.files?.[0] ?? null)} /></div>
                            )}
                          </div>
                          <div className="row-actions">
                            <button className="button button-secondary button-small" type="submit">Review replacement</button>
                            <button className="button button-secondary button-small" type="button" onClick={() => setReplaceId(null)}>Cancel</button>
                          </div>
                        </form>
                        {replaceReviewed && (
                          <div className="alert alert-warning" role="alert">
                            <p><strong>Review before confirming</strong></p>
                            <p>
                              {replaceForm.title} · {labelFor(difficultyLabels, replaceForm.difficulty)} · {replaceForm.fixed_points} pts · {labelFor(challengeStateLabels, replaceForm.state)}
                            </p>
                            {(item.solve_count ?? 0) > 0 || (item.attempt_count ?? 0) > 0 ? (
                              <p>
                                This challenge has existing solves or submissions. A new challenge record will be created, the old challenge will be archived, and all historical scores and submissions will be kept unchanged. Old solved status will not transfer to the new challenge.
                              </p>
                            ) : (
                              <p>No solves or submissions exist. The replacement will keep the same challenge ID.</p>
                            )}
                            <div className="row-actions">
                              <button className="button button-small" type="button" onClick={() => void confirmReplace(item)}>Confirm replacement</button>
                              <button className="button button-secondary button-small" type="button" onClick={() => setReplaceReviewed(false)}>Back to edit</button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    {canManage && edits[item.id] && (
                      <details className="admin-challenge-edit">
                        <summary>Repair / edit challenge details</summary>
                        <form className="stack-form" onSubmit={(e) => void saveRepair(e, item.id)}>
                          <div className="field-row">
                            <div className="field"><label htmlFor={`edit-title-${item.id}`}>Title</label><input id={`edit-title-${item.id}`} value={edits[item.id].title} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], title: e.target.value } })} required /></div>
                            <div className="field"><label htmlFor={`edit-cat-${item.id}`}>Category</label><select id={`edit-cat-${item.id}`} value={edits[item.id].category} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], category: e.target.value } })}>{categoryChoices.some((c) => c.slug === edits[item.id].category) ? null : <option value="">Select an official category</option>}{categoryChoices.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}</select>{categoryChoices.some((c) => c.name === item.category) ? null : <small className="hint">Legacy category “{item.category}” is not official. Select an official category to reassign this challenge.</small>}</div>
                            <div className="field"><label htmlFor={`edit-diff-${item.id}`}>Difficulty</label><select id={`edit-diff-${item.id}`} value={edits[item.id].difficulty} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], difficulty: e.target.value } })}>{DIFFICULTIES.map((value) => <option key={value} value={value}>{labelFor(difficultyLabels, value)}</option>)}</select></div>
                          </div>
                          <div className="field"><label htmlFor={`edit-desc-${item.id}`}>Description and instructions</label><textarea id={`edit-desc-${item.id}`} value={edits[item.id].description} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], description: e.target.value } })} required /></div>
                          <div className="field-row">
                            <div className="field"><label htmlFor={`edit-mode-${item.id}`}>Scoring</label><select id={`edit-mode-${item.id}`} value={edits[item.id].points_mode} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], points_mode: e.target.value } })}><option value="FIXED">Fixed</option><option value="DYNAMIC">Dynamic logarithmic</option></select></div>
                            {edits[item.id].points_mode === "FIXED" ? (
                              <div className="field"><label htmlFor={`edit-points-${item.id}`}>Base points</label><input id={`edit-points-${item.id}`} type="number" min={1} value={edits[item.id].fixed_points} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], fixed_points: e.target.value } })} /></div>
                            ) : (
                              <>
                                <div className="field"><label htmlFor={`edit-initial-${item.id}`}>Initial points</label><input id={`edit-initial-${item.id}`} type="number" min={1} value={edits[item.id].initial_points} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], initial_points: e.target.value } })} /></div>
                                <div className="field"><label htmlFor={`edit-min-${item.id}`}>Minimum points</label><input id={`edit-min-${item.id}`} type="number" min={0} value={edits[item.id].minimum_points} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], minimum_points: e.target.value } })} /></div>
                                <div className="field"><label htmlFor={`edit-span-${item.id}`}>Decay span</label><input id={`edit-span-${item.id}`} type="number" min={1} value={edits[item.id].decay_span} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], decay_span: e.target.value } })} /></div>
                              </>
                            )}
                            <div className="field"><label htmlFor={`edit-fb-${item.id}`}>First Blood bonus (empty = event default)</label><input id={`edit-fb-${item.id}`} type="number" min={0} value={edits[item.id].first_blood_bonus_points} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], first_blood_bonus_points: e.target.value } })} /></div>
                            <div className="field"><label htmlFor={`edit-hint-limit-${item.id}`}>Hint access limit (empty = unlimited)</label><input id={`edit-hint-limit-${item.id}`} type="number" min={0} value={edits[item.id].hint_limit} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], hint_limit: e.target.value } })} /></div>
                          </div>
                          <div className="field-row">
                            <div className="field"><label htmlFor={`edit-lock-${item.id}`}>Scheduled lock (optional)</label><input id={`edit-lock-${item.id}`} type="datetime-local" value={edits[item.id].lock_at} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], lock_at: e.target.value } })} /><small className="hint">Only challenges with an explicit lock schedule become unavailable at that time.</small></div>
                            {permissions.has("challenge.flag") && (
                              <div className="field"><label htmlFor={`edit-flag-${item.id}`}>New flag (write-only, optional)</label><input id={`edit-flag-${item.id}`} value={edits[item.id].flag} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], flag: e.target.value } })} autoComplete="off" /></div>
                            )}
                            <div className="field"><label htmlFor={`edit-reason-${item.id}`}>Repair reason / notes</label><input id={`edit-reason-${item.id}`} value={edits[item.id].reason} onChange={(e) => setEdits({ ...edits, [item.id]: { ...edits[item.id], reason: e.target.value } })} /></div>
                          </div>
                          <button className="button button-small" type="submit">Save repair</button>
                          <p className="hint">Points changes affect future solves only. Existing ledger entries stay unchanged. Repairs keep the same challenge ID and are recorded in the challenge history.</p>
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
                );
              })}
            </section>
          ))}
        </section>
        <section className="section-block panel">
          <h2>Challenge change history</h2>
          <div className="ctf-challenge-toolbar" aria-label="Challenge history filters">
            <select aria-label="Filter challenge history" value={historyFilter} onChange={(e) => setHistoryFilter(e.target.value)}>
              {historyFilters.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
            <input
              aria-label="Search challenge history"
              placeholder="Search history"
              value={historySearch}
              onChange={(e) => setHistorySearch(e.target.value)}
            />
          </div>
          {history.length === 0 ? (
            <p className="muted">No challenge activity matches these filters.</p>
          ) : (
            <div className="admin-table-wrap table-wrap">
              <table className="admin-table data-table">
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>Challenge</th>
                    <th>Administrator</th>
                    <th>Reason</th>
                    <th>Changes</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((entry) => (
                    <tr key={entry.id}>
                      <td>{formatDateTime(entry.created_at)}</td>
                      <td>{entry.action_label}</td>
                      <td>{entry.challenge_title}{entry.challenge_id ? ` (#${entry.challenge_id})` : ""}</td>
                      <td>{entry.actor ? `@${entry.actor.username}` : "System"}</td>
                      <td>{entry.reason || "—"}</td>
                      <td>{historyChanges(entry)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
