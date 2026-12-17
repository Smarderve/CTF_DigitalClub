import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, Allocation, EventStatistics } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import AdminNav from "../../components/AdminNav";
import { AccessDenied, PageShell, TopBar } from "../../components/Layout";
import {
  errorMessage,
  eventStateLabels,
  formatDateTime,
  formatLimit,
  registrationStatusLabels,
  statusClass,
} from "../../format";

interface AllocationDraft {
  competitor_limit: string;
  guest_limit: string;
  force: boolean;
  reason: string;
}

const editableStates = ["DRAFT", "PUBLISHED", "REGISTRATION_OPEN", "REGISTRATION_CLOSED"];

export default function AdminEventDetailPage() {
  const { id } = useParams();
  const eventId = Number(id);
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const canConfigure = permissions.has("event.configure");
  const canTransition = permissions.has("event.transition");
  const canManageAllocations = permissions.has("allocation.manage");

  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [stats, setStats] = useState<EventStatistics | null>(null);
  const [allocations, setAllocations] = useState<Allocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const [transitionReason, setTransitionReason] = useState("");
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [transitionBlocking, setTransitionBlocking] = useState<string[]>([]);
  const [transitioning, setTransitioning] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<number, AllocationDraft>>({});
  const [allocationErrors, setAllocationErrors] = useState<Record<number, string>>({});
  const [savingAllocation, setSavingAllocation] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [eventData, statsData, allocationData] = await Promise.all([
        api.getAdminEvent(eventId),
        api.getEventStatistics(eventId),
        api.getEventAllocations(eventId),
      ]);
      setEvent(eventData);
      setStats(statsData);
      setAllocations(allocationData.results);
      const nextDrafts: Record<number, AllocationDraft> = {};
      for (const item of allocationData.results) {
        nextDrafts[item.university.id] = {
          competitor_limit: item.competitor_limit === null ? "" : String(item.competitor_limit),
          guest_limit: item.guest_limit === null ? "" : String(item.guest_limit),
          force: false,
          reason: "",
        };
      }
      setDrafts(nextDrafts);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) setDenied(true);
      else setError(errorMessage(err, "The event could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleTransition(toState: string) {
    setTransitioning(toState);
    setTransitionError(null);
    setTransitionBlocking([]);
    setNotice(null);
    try {
      const updated = await api.transitionEvent(eventId, toState, transitionReason);
      setTransitionReason("");
      setNotice(`Event state changed to ${eventStateLabels[updated.state] ?? updated.state}.`);
      await load();
    } catch (err) {
      setTransitionError(errorMessage(err, "The event state could not be changed."));
      if (err instanceof ApiError) {
        const blocking = (err.details as { blocking?: unknown }).blocking;
        if (Array.isArray(blocking)) setTransitionBlocking(blocking.map(String));
      }
    } finally {
      setTransitioning(null);
    }
  }

  function updateDraft(universityId: number, patch: Partial<AllocationDraft>) {
    setDrafts((current) => ({
      ...current,
      [universityId]: {
        ...(current[universityId] ?? { competitor_limit: "", guest_limit: "", force: false, reason: "" }),
        ...patch,
      },
    }));
  }

  async function saveAllocation(universityId: number, event: FormEvent) {
    event.preventDefault();
    const draft = drafts[universityId];
    if (!draft) return;
    setSavingAllocation(universityId);
    setAllocationErrors((current) => ({ ...current, [universityId]: "" }));
    setNotice(null);
    try {
      await api.updateAllocation(eventId, universityId, {
        competitor_limit: draft.competitor_limit.trim() === "" ? null : Number(draft.competitor_limit),
        guest_limit: draft.guest_limit.trim() === "" ? null : Number(draft.guest_limit),
        force: draft.force,
        reason: draft.reason,
      });
      setNotice("Quota updated.");
      await load();
    } catch (err) {
      setAllocationErrors((current) => ({
        ...current,
        [universityId]: errorMessage(err, "The quota could not be updated."),
      }));
    } finally {
      setSavingAllocation(null);
    }
  }

  return (
    <>
      <TopBar>
        <Link to="/">Account</Link>
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        <AdminNav />
        {denied ? (
          <AccessDenied />
        ) : loading ? (
          <div className="section-block" role="status">
            <p className="muted">Loading event…</p>
          </div>
        ) : error ? (
          <div className="state-panel" role="alert">
            <p className="eyebrow error-text">Event unavailable</p>
            <h1>Event could not be loaded</h1>
            <p>{error}</p>
            <Link className="button button-secondary" to="/admin/events">
              Back to events
            </Link>
          </div>
        ) : event && stats ? (
          <>
            <div className="section-head">
              <div>
                <p className="eyebrow">
                  <Link to="/admin/events">Events</Link> / {event.slug}
                </p>
                <div className="title-row">
                  <h1>{event.name}</h1>
                  <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
                </div>
              </div>
              <div className="row-actions">
                {canConfigure && editableStates.includes(event.state) && (
                  <Link className="button button-secondary" to={`/admin/events/${event.id}/edit`}>
                    Edit event
                  </Link>
                )}
                <Link className="button button-secondary" to={`/admin/registrations?event=${event.id}`}>
                  Applications
                </Link>
              </div>
            </div>

            {notice && (
              <div className="alert alert-success" role="status">
                {notice}
              </div>
            )}

            <section className="section-block" aria-labelledby="lifecycle-heading">
              <div className="section-head">
                <h2 id="lifecycle-heading">Lifecycle</h2>
              </div>
              <dl className="details">
                <div>
                  <dt>Current state</dt>
                  <dd>{eventStateLabels[event.state] ?? event.state}</dd>
                </div>
                <div>
                  <dt>Allowed next states</dt>
                  <dd>{event.allowed_transitions.length > 0 ? event.allowed_transitions.map((state) => eventStateLabels[state] ?? state).join(", ") : "None (terminal state)"}</dd>
                </div>
                <div>
                  <dt>Scoreboard freeze (D-14)</dt>
                  <dd>
                    {event.scoreboard_freeze_enabled ? "Enabled" : "Disabled"} — independent of lifecycle state{" "}
                    {event.state === "FROZEN" ? "(lifecycle is FROZEN)" : ""}
                  </dd>
                </div>
                <div>
                  <dt>Creator</dt>
                  <dd>{event.created_by ? `${event.created_by.full_name} (${event.created_by.email})` : "—"}</dd>
                </div>
              </dl>
              {transitionError && (
                <div className="alert alert-error" role="alert">
                  {transitionError}
                  {transitionBlocking.length > 0 && (
                    <ul className="plain-list">
                      {transitionBlocking.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {canTransition && event.allowed_transitions.length > 0 && (
                <div className="transition-box">
                  <div className="field">
                    <label htmlFor="transition_reason">Transition reason (required to reopen or start early)</label>
                    <input
                      id="transition_reason"
                      maxLength={500}
                      value={transitionReason}
                      onChange={(e) => setTransitionReason(e.target.value)}
                    />
                  </div>
                  <div className="actions">
                    {event.allowed_transitions.map((toState) => (
                      <button
                        key={toState}
                        type="button"
                        className="button button-secondary"
                        disabled={transitioning !== null}
                        onClick={() => void handleTransition(toState)}
                      >
                        {transitioning === toState
                          ? "Changing…"
                          : `Change to ${eventStateLabels[toState] ?? toState}`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!canTransition && (
                <p className="hint">Your account does not have permission to change the event lifecycle.</p>
              )}
            </section>

            <section className="section-block" aria-labelledby="event-config-heading">
              <div className="section-head">
                <h2 id="event-config-heading">Event information</h2>
              </div>
              <dl className="details">
                <div>
                  <dt>Slug</dt>
                  <dd>{event.slug}</dd>
                </div>
                <div>
                  <dt>Registration window</dt>
                  <dd>
                    {formatDateTime(event.registration_opens_at)} to {formatDateTime(event.registration_closes_at)}
                  </dd>
                </div>
                <div>
                  <dt>Event dates</dt>
                  <dd>
                    {formatDateTime(event.starts_at)} to {formatDateTime(event.ends_at)} ({event.timezone})
                  </dd>
                </div>
                <div>
                  <dt>Event capacity</dt>
                  <dd>
                    Competitors: {event.competitor_reserved} reserved / {formatLimit(event.competitor_capacity)} · Guests:{" "}
                    {event.guest_reserved} reserved / {formatLimit(event.guest_capacity)}
                  </dd>
                </div>
                <div>
                  <dt>Description</dt>
                  <dd>{event.description || "—"}</dd>
                </div>
                <div>
                  <dt>Rules</dt>
                  <dd>{event.rules_text || "—"}</dd>
                </div>
              </dl>
            </section>

            <section className="section-block" aria-labelledby="statistics-heading">
              <div className="section-head">
                <h2 id="statistics-heading">Registration statistics</h2>
              </div>
              <dl className="metric-list">
                <div>
                  <dt>Total applications</dt>
                  <dd>{stats.total_applications}</dd>
                </div>
                <div>
                  <dt>Pending reviews</dt>
                  <dd>{stats.pending_reviews}</dd>
                </div>
                <div>
                  <dt>Approved</dt>
                  <dd>{stats.approved}</dd>
                </div>
                <div>
                  <dt>Rejected</dt>
                  <dd>{stats.rejected}</dd>
                </div>
                <div>
                  <dt>Cancelled</dt>
                  <dd>{stats.cancelled}</dd>
                </div>
                <div>
                  <dt>Expired</dt>
                  <dd>{stats.expired}</dd>
                </div>
                <div>
                  <dt>Released slots</dt>
                  <dd>{stats.released_slots}</dd>
                </div>
              </dl>
              <div className="field-row">
                <div>
                  <p className="label-line">By audience</p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Audience</th>
                          <th>Total</th>
                          <th>Pending</th>
                          <th>Approved</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(["COMPETITOR", "GUEST"] as const).map((audience) => (
                          <tr key={audience}>
                            <td>{audience === "COMPETITOR" ? "Competitor" : "Guest"}</td>
                            <td>{stats.by_audience[audience].total}</td>
                            <td>{stats.by_audience[audience].pending}</td>
                            <td>{stats.by_audience[audience].approved}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div>
                  <p className="label-line">By status</p>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Status</th>
                          <th>Count</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(stats.status_counts).map(([status, count]) => (
                          <tr key={status}>
                            <td>{registrationStatusLabels[status] ?? status}</td>
                            <td>{count}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </section>

            <section className="section-block" aria-labelledby="quotas-heading">
              <div className="section-head">
                <h2 id="quotas-heading">University quotas</h2>
              </div>
              <p className="muted">
                Defaults: KIUT has 5 competitor places and unlimited guest places. Other universities start with 5
                competitor places and 10 guest places. Leave a limit empty for unlimited. Lowering a limit below the
                reserved count needs a force override and a reason.
              </p>
              {allocations.length === 0 ? (
                <p className="hint">No university allocations exist for this event yet.</p>
              ) : (
                <div className="list-stack">
                  {allocations.map((allocation) => {
                    const universityId = allocation.university.id;
                    const draft = drafts[universityId] ?? {
                      competitor_limit: "",
                      guest_limit: "",
                      force: false,
                      reason: "",
                    };
                    const locked = !editableStates.includes(event.state);
                    return (
                      <form
                        key={allocation.id}
                        className="panel"
                        onSubmit={(submitEvent) => void saveAllocation(universityId, submitEvent)}
                      >
                        <div className="panel-head">
                          <div>
                            <h3>
                              {allocation.university.short_name} — {allocation.university.name}
                            </h3>
                            <p className="muted">
                              Competitors: {allocation.competitor_reserved} reserved,{" "}
                              {allocation.competitor_released} released,{" "}
                              {allocation.competitor_available === null ? "unlimited" : `${allocation.competitor_available} available`} ·
                              Guests: {allocation.guest_reserved} reserved, {allocation.guest_released} released,{" "}
                              {allocation.guest_available === null ? "unlimited" : `${allocation.guest_available} available`}
                            </p>
                          </div>
                        </div>
                        {allocationErrors[universityId] && (
                          <div className="alert alert-error" role="alert">
                            {allocationErrors[universityId]}
                          </div>
                        )}
                        {canManageAllocations && !locked ? (
                          <>
                            <div className="field-row">
                              <div className="field">
                                <label htmlFor={`comp_limit_${universityId}`}>Competitor limit</label>
                                <input
                                  id={`comp_limit_${universityId}`}
                                  type="number"
                                  min={0}
                                  placeholder="Unlimited"
                                  value={draft.competitor_limit}
                                  onChange={(e) => updateDraft(universityId, { competitor_limit: e.target.value })}
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`guest_limit_${universityId}`}>Guest limit</label>
                                <input
                                  id={`guest_limit_${universityId}`}
                                  type="number"
                                  min={0}
                                  placeholder="Unlimited"
                                  value={draft.guest_limit}
                                  onChange={(e) => updateDraft(universityId, { guest_limit: e.target.value })}
                                />
                              </div>
                            </div>
                            <div className="field-row">
                              <label className="inline-check">
                                <input
                                  type="checkbox"
                                  checked={draft.force}
                                  onChange={(e) => updateDraft(universityId, { force: e.target.checked })}
                                />
                                Force below reserved
                              </label>
                              <div className="field">
                                <label htmlFor={`reason_${universityId}`}>Reason</label>
                                <input
                                  id={`reason_${universityId}`}
                                  maxLength={500}
                                  value={draft.reason}
                                  onChange={(e) => updateDraft(universityId, { reason: e.target.value })}
                                />
                              </div>
                            </div>
                            <button
                              className="button button-secondary button-small"
                              type="submit"
                              disabled={savingAllocation === universityId}
                            >
                              {savingAllocation === universityId ? "Saving…" : "Save quota"}
                            </button>
                          </>
                        ) : (
                          <p className="hint">
                            {locked
                              ? "Quotas cannot be changed in this event state."
                              : "Your account does not have permission to change quotas."}{" "}
                            Competitor limit: {formatLimit(allocation.competitor_limit)} · Guest limit:{" "}
                            {formatLimit(allocation.guest_limit)}
                          </p>
                        )}
                      </form>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        ) : null}
      </PageShell>
    </>
  );
}
