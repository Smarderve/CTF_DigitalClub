import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import buildingIcon from "@iconify-icons/lucide/building-2";
import { api, fieldErrors } from "../../api/client";
import type { AdminUniversity, UniversityStatistics } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { AccessDenied, FieldError } from "../../components/Layout";
import {
  errorMessage,
  eventStateLabels,
  formatLimit,
  statusClass,
  universityTypeLabels,
} from "../../format";

interface UniversityDraft {
  name: string;
  short_name: string;
  type: string;
  active: boolean;
}

export default function AdminUniversitiesPage() {
  const { session } = useAuth();
  const canManage = Boolean(session?.permissions.includes("university.manage"));

  const [universities, setUniversities] = useState<AdminUniversity[]>([]);
  const [drafts, setDrafts] = useState<Record<number, UniversityDraft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [shortName, setShortName] = useState("");
  const [type, setType] = useState("OTHER");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createErrors, setCreateErrors] = useState<Record<string, string[]>>({});

  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});
  const [rowNotices, setRowNotices] = useState<Record<number, string>>({});
  const [savingId, setSavingId] = useState<number | null>(null);

  const [statsId, setStatsId] = useState<number | null>(null);
  const [stats, setStats] = useState<UniversityStatistics | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState<string | null>(null);

  function applyUniversities(items: AdminUniversity[]) {
    setUniversities(items);
    const next: Record<number, UniversityDraft> = {};
    for (const item of items) {
      next[item.id] = {
        name: item.name,
        short_name: item.short_name,
        type: item.type,
        active: item.active,
      };
    }
    setDrafts(next);
  }

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    api
      .getAdminUniversities()
      .then((data) => {
        if (!cancelled) applyUniversities(data.results);
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err, "Universities could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [canManage]);

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    setCreateError(null);
    setCreateErrors({});
    try {
      const created = await api.createAdminUniversity({ name, short_name: shortName, type, active: true });
      applyUniversities([...universities, created].sort((a, b) => a.name.localeCompare(b.name)));
      setName("");
      setShortName("");
      setType("OTHER");
    } catch (err) {
      setCreateErrors(fieldErrors(err));
      setCreateError(errorMessage(err, "The university could not be created."));
    } finally {
      setCreating(false);
    }
  }

  function updateDraft(id: number, patch: Partial<UniversityDraft>) {
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));
  }

  async function saveUniversity(id: number, event: FormEvent) {
    event.preventDefault();
    const draft = drafts[id];
    if (!draft) return;
    setSavingId(id);
    setRowErrors((current) => ({ ...current, [id]: "" }));
    setRowNotices((current) => ({ ...current, [id]: "" }));
    try {
      const updated = await api.updateAdminUniversity(id, draft);
      applyUniversities(universities.map((item) => (item.id === id ? updated : item)));
      setRowNotices((current) => ({ ...current, [id]: "Saved." }));
    } catch (err) {
      setRowErrors((current) => ({ ...current, [id]: errorMessage(err, "The university could not be updated.") }));
    } finally {
      setSavingId(null);
    }
  }

  async function loadStatistics(id: number) {
    setStatsId(id);
    setStatsLoading(true);
    setStatsError(null);
    try {
      setStats(await api.getUniversityStatistics(id));
    } catch (err) {
      setStats(null);
      setStatsError(errorMessage(err, "University statistics could not be loaded."));
    } finally {
      setStatsLoading(false);
    }
  }

  return (
    <>
      <div className="admin-page">
        {!canManage ? (
          <div data-tour="admin-universities">
            <AccessDenied message="University management needs the university.manage permission." />
          </div>
        ) : (
          <>
            <section className="landing-head" data-tour="admin-universities">
              <p className="eyebrow">Administration</p>
              <h1>
                <Icon icon={buildingIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
                Universities
              </h1>
              <p className="lead">Create and maintain universities. Deactivation is refused while an event still has active slot reservations for the university.</p>
            </section>

            <section className="section-block" aria-labelledby="create-university-heading">
              <div className="section-head">
                <h2 id="create-university-heading">Add a university</h2>
              </div>
              <form className="panel" onSubmit={handleCreate} noValidate>
                {createError && (
                  <div className="alert alert-error" role="alert">
                    {createError}
                  </div>
                )}
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="university_name">Name</label>
                    <input
                      id="university_name"
                      required
                      maxLength={150}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={Boolean(createErrors.name)}
                    />
                    <FieldError messages={createErrors.name} />
                  </div>
                  <div className="field">
                    <label htmlFor="university_short_name">Short name or code</label>
                    <input
                      id="university_short_name"
                      required
                      maxLength={30}
                      value={shortName}
                      onChange={(e) => setShortName(e.target.value)}
                      aria-invalid={Boolean(createErrors.short_name)}
                    />
                    <FieldError messages={createErrors.short_name} />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="university_type">Category</label>
                  <select
                    id="university_type"
                    value={type}
                    onChange={(e) => setType(e.target.value)}
                    aria-invalid={Boolean(createErrors.type)}
                  >
                    <option value="OTHER">Other university (default 5 competitor / 10 guest)</option>
                    <option value="KIUT">KIUT (default 5 competitor / unlimited guest)</option>
                  </select>
                  <FieldError messages={createErrors.type} />
                </div>
                <button className="button" type="submit" disabled={creating}>
                  {creating ? "Creating…" : "Create university"}
                </button>
              </form>
            </section>

            <section className="section-block" aria-labelledby="university-list-heading">
              <div className="section-head">
                <h2 id="university-list-heading">All universities</h2>
              </div>
              {loading && (
                <div role="status">
                  <p className="muted">Loading universities…</p>
                </div>
              )}
              {error && (
                <div className="alert alert-error" role="alert">
                  {error}
                </div>
              )}
              {!loading && !error && universities.length === 0 && (
                <p className="muted">No universities are configured yet.</p>
              )}
              {!loading && !error && universities.length > 0 && (
                <div className="list-stack">
                  {universities.map((university) => {
                    const draft = drafts[university.id];
                    if (!draft) return null;
                    return (
                      <form
                        key={university.id}
                        className="panel"
                        onSubmit={(submitEvent) => void saveUniversity(university.id, submitEvent)}
                      >
                        <div className="panel-head">
                          <div>
                            <h3>
                              {university.short_name} — {university.name}
                            </h3>
                            <p className="muted">
                              {university.type === "KIUT" ? "KIUT" : "Other university"}
                              {university.is_unlisted ? " · Unlisted institution" : ""} ·{" "}
                              <span className={university.active ? "badge badge-success" : "badge"}>
                                {university.active ? "Active" : "Inactive"}
                              </span>
                            </p>
                          </div>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => void loadStatistics(university.id)}
                          >
                            View statistics
                          </button>
                        </div>
                        {rowErrors[university.id] && (
                          <div className="alert alert-error" role="alert">
                            {rowErrors[university.id]}
                          </div>
                        )}
                        {rowNotices[university.id] && (
                          <div className="alert alert-success" role="status">
                            {rowNotices[university.id]}
                          </div>
                        )}
                        <div className="field-row">
                          <div className="field">
                            <label htmlFor={`name_${university.id}`}>Name</label>
                            <input
                              id={`name_${university.id}`}
                              required
                              maxLength={150}
                              value={draft.name}
                              onChange={(e) => updateDraft(university.id, { name: e.target.value })}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`short_${university.id}`}>Short name or code</label>
                            <input
                              id={`short_${university.id}`}
                              required
                              maxLength={30}
                              value={draft.short_name}
                              onChange={(e) => updateDraft(university.id, { short_name: e.target.value })}
                            />
                          </div>
                        </div>
                        <div className="field-row">
                          <div className="field">
                            <label htmlFor={`type_${university.id}`}>Category</label>
                            <select
                              id={`type_${university.id}`}
                              value={draft.type}
                              onChange={(e) => updateDraft(university.id, { type: e.target.value })}
                            >
                              <option value="OTHER">{universityTypeLabels.OTHER}</option>
                              <option value="KIUT">{universityTypeLabels.KIUT}</option>
                            </select>
                          </div>
                          <div className="field field-check">
                            <span className="label-text">Status</span>
                            <label className="inline-check">
                              <input
                                type="checkbox"
                                checked={draft.active}
                                onChange={(e) => updateDraft(university.id, { active: e.target.checked })}
                              />
                              Active
                            </label>
                          </div>
                        </div>
                        <button className="button button-secondary button-small" type="submit" disabled={savingId === university.id}>
                          {savingId === university.id ? "Saving…" : "Save university"}
                        </button>
                      </form>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="section-block" aria-labelledby="university-stats-heading">
              <div className="section-head">
                <h2 id="university-stats-heading">University participation</h2>
              </div>
              {statsId === null && <p className="muted">Select “View statistics” on a university to see its event participation and registration counts.</p>}
              {statsLoading && (
                <div role="status">
                  <p className="muted">Loading statistics…</p>
                </div>
              )}
              {statsError && (
                <div className="alert alert-error" role="alert">
                  {statsError}
                </div>
              )}
              {stats && !statsLoading && (
                <>
                  <h3>
                    {stats.university.short_name} — {stats.university.name}
                  </h3>
                  <dl className="metric-list">
                    <div>
                      <dt>Events with an allocation</dt>
                      <dd>{stats.totals.events}</dd>
                    </div>
                    <div>
                      <dt>Applications</dt>
                      <dd>{stats.totals.applications}</dd>
                    </div>
                    <div>
                      <dt>Approved</dt>
                      <dd>{stats.totals.approved}</dd>
                    </div>
                    <div>
                      <dt>Pending reviews</dt>
                      <dd>{stats.totals.pending_reviews}</dd>
                    </div>
                  </dl>
                  {stats.events.length === 0 ? (
                    <p className="muted">This university has no event allocations yet.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Event</th>
                            <th>State</th>
                            <th>Competitor quota</th>
                            <th>Guest quota</th>
                            <th>Applications</th>
                            <th>Approved</th>
                            <th>Pending</th>
                            <th>Released</th>
                          </tr>
                        </thead>
                        <tbody>
                          {stats.events.map((row) => (
                            <tr key={row.event.id}>
                              <td>
                                <Link to={`/admin/events/${row.event.id}`}>{row.event.name}</Link>
                              </td>
                              <td>
                                <span className={statusClass(row.event.state)}>
                                  {eventStateLabels[row.event.state] ?? row.event.state}
                                </span>
                              </td>
                              <td>
                                {row.competitor_reserved} reserved / {formatLimit(row.competitor_limit)}
                              </td>
                              <td>
                                {row.guest_reserved} reserved / {formatLimit(row.guest_limit)}
                              </td>
                              <td>{row.applications}</td>
                              <td>{row.approved}</td>
                              <td>{row.pending_reviews}</td>
                              <td>{row.released}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
