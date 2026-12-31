import { useEffect, useState, type FormEvent } from "react";
import { Icon } from "@iconify/react";
import historyIcon from "@iconify-icons/lucide/history";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AuditEntry, RetentionHoldItem, RetentionRunItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import {
  formatDateTime,
  labelFor,
  retentionCategoryLabels,
  statusClass,
} from "../../format";

function DetailValue({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <>—</>;
  if (typeof value === "object") return <>{JSON.stringify(value)}</>;
  return <>{String(value)}</>;
}

function DetailList({ details }: { details: Record<string, unknown> }) {
  const entries = Object.entries(details ?? {});
  if (entries.length === 0) return <span className="hint">No extra details</span>;
  return (
    <dl className="kv-list">
      {entries.map(([key, value]) => (
        <div key={key}>
          <dt>{key.replaceAll("_", " ")}</dt>
          <dd>
            <DetailValue value={value} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default function AdminAuditPage() {
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const [action, setAction] = useState("");
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [runs, setRuns] = useState<RetentionRunItem[]>([]);
  const [holds, setHolds] = useState<RetentionHoldItem[]>([]);
  const [holdForm, setHoldForm] = useState({ event_id: "", category: "ALL", reason: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = async (actionFilter = action) => {
    try {
      if (permissions.has("audit.read")) {
        const data = await api.getAuditLogs({ action: actionFilter });
        setEntries(data.results);
      }
      if (permissions.has("participant.manage")) {
        const [runData, holdData] = await Promise.all([api.getRetentionRuns(), api.getRetentionHolds()]);
        setRuns(runData.results);
        setHolds(holdData.results);
      }
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Records could not be loaded.");
    }
  };

  useEffect(() => {
    void load();
    if (permissions.has("participant.manage")) {
      api
        .getAdminEvents()
        .then((data) => {
          setEvents(data.results);
          if (data.results.length > 0) setHoldForm((current) => ({ ...current, event_id: String(data.results[0].id) }));
        })
        .catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    await load(action);
  };

  const runRetention = async () => {
    setNotice("");
    setError("");
    try {
      const result = await api.runRetention();
      setNotice(`Retention completed with ${result.count} category run(s).`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Retention run failed.");
    }
  };

  const openHold = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      await api.openRetentionHold({ event_id: Number(holdForm.event_id), category: holdForm.category, reason: holdForm.reason });
      setHoldForm({ ...holdForm, reason: "" });
      setNotice("Dispute hold opened. Affected deletion is suspended.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hold could not be opened.");
    }
  };

  const closeHold = async (id: number) => {
    setNotice("");
    setError("");
    try {
      await api.closeRetentionHold(id);
      setNotice("Hold closed. Retention can resume.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Hold could not be closed.");
    }
  };

  return (
    <>
      <div className="admin-page">
        <div className="section-head" data-tour="admin-audit">
          <div>
            <p className="eyebrow">Oversight</p>
            <h1>
              <Icon icon={historyIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
              Audit and retention
            </h1>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}

        {permissions.has("audit.read") && (
          <section>
            <div className="section-head">
              <h2>Audit log</h2>
              <span className="muted">{entries.length} entr{entries.length === 1 ? "y" : "ies"}</span>
            </div>
            <form className="field-row" onSubmit={search} style={{ marginBottom: 14 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="audit-action">Filter by action code</label>
                <input id="audit-action" value={action} onChange={(e) => setAction(e.target.value)} placeholder="e.g. score, challenge, ticket" />
              </div>
              <div className="field" style={{ marginBottom: 0, justifyContent: "flex-end" }}>
                <button className="button button-secondary" type="submit">Search audit log</button>
              </div>
            </form>
            {entries.length === 0 ? (
              <div className="empty-state">No audit entries match this filter.</div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Actor</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Outcome</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((entry) => (
                      <tr key={entry.id}>
                        <td>{formatDateTime(entry.created_at)}</td>
                        <td>{entry.actor_username ?? "System"}</td>
                        <td><code>{entry.action_code}</code></td>
                        <td>
                          {entry.target_type}
                          <div className="cell-sub">{entry.target_id}</div>
                        </td>
                        <td>
                          <span className={statusClass(entry.outcome)}>
                            {entry.outcome.charAt(0) + entry.outcome.slice(1).toLowerCase()}
                          </span>
                        </td>
                        <td>{entry.reason || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {permissions.has("participant.manage") && (
          <>
            <section className="section-block panel">
              <div className="section-head">
                <h2>Retention schedule</h2>
                <button className="button button-secondary" type="button" onClick={() => void runRetention()}>
                  Run retention now
                </button>
              </div>
              <p className="hint">
                Runs document deletion (14 days), registration anonymization (1 year), submission and check-in deletion (90 days), audit purge (1 year) and IP truncation (30 days).
              </p>
              {runs.length === 0 ? (
                <div className="empty-state" style={{ marginTop: 12 }}>No retention runs recorded yet.</div>
              ) : (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th className="num">Affected</th>
                        <th className="num">Skipped (hold)</th>
                        <th>Details</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run, index) => (
                        <tr key={run.id ?? index}>
                          <td>
                            {labelFor(retentionCategoryLabels, run.category)}
                            {run.run_at && <div className="cell-sub">{formatDateTime(run.run_at)}</div>}
                          </td>
                          <td className="num">{run.affected_count}</td>
                          <td className="num">{run.skipped_count}</td>
                          <td>
                            <details className="audit-details">
                              <summary>Show details</summary>
                              <DetailList details={run.details} />
                            </details>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="section-block panel">
              <h2>Dispute holds</h2>
              <p className="hint" style={{ marginBottom: 12 }}>
                An open hold suspends deletion for the selected category until it is closed.
              </p>
              <form className="field-row" onSubmit={openHold}>
                <div className="field">
                  <label htmlFor="hold-event">Event</label>
                  <select id="hold-event" value={holdForm.event_id} onChange={(e) => setHoldForm({ ...holdForm, event_id: e.target.value })} required>
                    {events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="hold-category">Category</label>
                  <select id="hold-category" value={holdForm.category} onChange={(e) => setHoldForm({ ...holdForm, category: e.target.value })}>
                    {Object.entries(retentionCategoryLabels).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="hold-reason">Reason</label>
                  <input id="hold-reason" value={holdForm.reason} onChange={(e) => setHoldForm({ ...holdForm, reason: e.target.value })} required />
                </div>
                <div className="field" style={{ justifyContent: "flex-end" }}>
                  <button className="button" type="submit" disabled={!holdForm.event_id}>Open hold</button>
                </div>
              </form>
              {holds.length === 0 ? (
                <div className="empty-state" style={{ marginTop: 12 }}>No dispute holds.</div>
              ) : (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Category</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {holds.map((hold) => (
                        <tr key={hold.id}>
                          <td>{events.find((item) => item.id === hold.event_id)?.name ?? `Event #${hold.event_id}`}</td>
                          <td>{labelFor(retentionCategoryLabels, hold.category)}</td>
                          <td>{hold.reason}</td>
                          <td>
                            <span className={hold.active ? "badge badge-warning" : "badge badge-success"}>
                              {hold.active ? "Open" : "Closed"}
                            </span>
                            <div className="cell-sub">{formatDateTime(hold.opened_at)}</div>
                          </td>
                          <td>
                            {hold.active && (
                              <button className="button button-secondary button-small" type="button" onClick={() => void closeHold(hold.id)}>
                                Close hold
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
