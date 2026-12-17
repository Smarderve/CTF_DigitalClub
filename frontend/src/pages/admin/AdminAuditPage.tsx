import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AuditEntry, RetentionHoldItem, RetentionRunItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import AdminNav from "../../components/AdminNav";
import { PageShell, TopBar } from "../../components/Layout";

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

  const load = async () => {
    try {
      if (permissions.has("audit.read")) {
        const data = await api.getAuditLogs({ action });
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
      void (api as unknown as { getAdminEvents: () => Promise<{ results: AdminEvent[] }> }).getAdminEvents().then((data) => {
        setEvents(data.results);
        if (data.results.length > 0) setHoldForm((current) => ({ ...current, event_id: String(data.results[0].id) }));
      }).catch(() => undefined);
    }
  }, []);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    await load();
  };

  const runRetention = async () => {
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
      <TopBar>
        <Link to="/">Account</Link>
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        <AdminNav />
        <div className="section-head"><div><p className="eyebrow">Oversight</p><h1>Audit and retention</h1></div></div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {permissions.has("audit.read") && (
          <section className="section-block">
            <form className="field-row" onSubmit={search}>
              <div className="field"><label htmlFor="audit-action">Filter by action code</label><input id="audit-action" value={action} onChange={(e) => setAction(e.target.value)} placeholder="e.g. score, challenge, ticket" /></div>
              <button className="button button-secondary" type="submit">Search audit log</button>
            </form>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Time</th><th>Actor</th><th>Action</th><th>Target</th><th>Outcome</th><th>Reason</th></tr></thead>
                <tbody>
                  {entries.map((entry) => (
                    <tr key={entry.id}>
                      <td>{new Date(entry.created_at).toLocaleString()}</td><td>{entry.actor_username ?? "system"}</td><td>{entry.action_code}</td><td>{entry.target_type} {entry.target_id}</td><td>{entry.outcome}</td><td>{entry.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
        {permissions.has("participant.manage") && (
          <>
            <section className="section-block panel">
              <div className="section-head"><h2>Retention schedule</h2><button className="button button-secondary" type="button" onClick={() => void runRetention()}>Run retention now</button></div>
              <p className="hint">Runs document deletion (14 days), registration anonymization (1 year), submission and check-in deletion (90 days), audit purge (1 year) and IP truncation (30 days).</p>
              {runs.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Category</th><th>Affected</th><th>Skipped (hold)</th><th>Details</th></tr></thead>
                    <tbody>{runs.map((run, index) => <tr key={run.id ?? index}><td>{run.category}</td><td>{run.affected_count}</td><td>{run.skipped_count}</td><td>{JSON.stringify(run.details)}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
            <section className="section-block panel">
              <h2>Dispute holds</h2>
              <form className="field-row" onSubmit={openHold}>
                <div className="field"><label htmlFor="hold-event">Event</label><select id="hold-event" value={holdForm.event_id} onChange={(e) => setHoldForm({ ...holdForm, event_id: e.target.value })} required>{events.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>
                <div className="field"><label htmlFor="hold-category">Category</label><select id="hold-category" value={holdForm.category} onChange={(e) => setHoldForm({ ...holdForm, category: e.target.value })}>{["ALL", "IDENTITY_DOCUMENTS", "REGISTRATION_IDENTITY", "SUBMISSIONS", "CHECKINS", "AUDIT_LOGS"].map((value) => <option key={value} value={value}>{value}</option>)}</select></div>
                <div className="field"><label htmlFor="hold-reason">Reason</label><input id="hold-reason" value={holdForm.reason} onChange={(e) => setHoldForm({ ...holdForm, reason: e.target.value })} required /></div>
                <button className="button" type="submit" disabled={!holdForm.event_id}>Open hold</button>
              </form>
              {holds.length > 0 && (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead><tr><th>Event</th><th>Category</th><th>Reason</th><th>Status</th><th></th></tr></thead>
                    <tbody>{holds.map((hold) => <tr key={hold.id}><td>{hold.event_id}</td><td>{hold.category}</td><td>{hold.reason}</td><td>{hold.active ? "Open" : "Closed"}</td><td>{hold.active && <button className="button button-secondary button-small" type="button" onClick={() => void closeHold(hold.id)}>Close hold</button>}</td></tr>)}</tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </PageShell>
    </>
  );
}
