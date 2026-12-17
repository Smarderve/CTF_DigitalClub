import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AdminLeaderboardRow, ScoreAdjustmentItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import AdminNav from "../../components/AdminNav";
import { PageShell, TopBar } from "../../components/Layout";

export default function AdminScoringPage() {
  const { session } = useAuth();
  const permissions = new Set(session?.permissions ?? []);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [eventSlug, setEventSlug] = useState("");
  const [rows, setRows] = useState<AdminLeaderboardRow[]>([]);
  const [frozen, setFrozen] = useState(false);
  const [adjustments, setAdjustments] = useState<ScoreAdjustmentItem[]>([]);
  const [form, setForm] = useState({ user_id: "", points: "", reason: "" });
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reconcile, setReconcile] = useState("");

  const loadBoard = useCallback(async (slug: string) => {
    if (!slug) return;
    try {
      const data = await api.getAdminLeaderboard(slug);
      setRows(data.results);
      setFrozen(data.frozen);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Leaderboard could not be loaded.");
    }
  }, []);

  const loadAdjustments = useCallback(async () => {
    try {
      const data = await api.getScoreAdjustments();
      setAdjustments(data.results);
    } catch {
      // Permissions may not include adjustment listing.
    }
  }, []);

  useEffect(() => {
    void (api as unknown as { getAdminEvents: () => Promise<{ results: AdminEvent[] }> }).getAdminEvents().then((data) => {
      setEvents(data.results);
      if (data.results.length > 0) {
        setEventSlug(data.results[0].slug);
        void loadBoard(data.results[0].slug);
      }
    }).catch((err) => setError(err instanceof ApiError ? err.message : "Events could not be loaded."));
    void loadAdjustments();
  }, [loadBoard, loadAdjustments]);

  const adjust = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      const result = await api.createScoreAdjustment({ event: eventSlug, user_id: Number(form.user_id), points: Number(form.points), reason: form.reason });
      setNotice(result.requires_dual_approval ? "Adjustment created and waiting for a second Scoring Administrator." : "Adjustment applied and audited.");
      setForm({ user_id: "", points: "", reason: "" });
      await loadBoard(eventSlug);
      await loadAdjustments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Adjustment could not be created.");
    }
  };

  const approve = async (id: number) => {
    try {
      await api.approveScoreAdjustment(id);
      setNotice("Adjustment approved and added to the ledger.");
      await loadBoard(eventSlug);
      await loadAdjustments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Adjustment could not be approved.");
    }
  };

  const runReconcile = async () => {
    try {
      const result = await api.reconcileScores(eventSlug);
      setReconcile(result.consistent ? `Ledger consistent: ${result.solves} solves and ${result.solve_ledger_entries} ledger entries.` : "Ledger mismatch found. Review before publishing results.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reconciliation failed.");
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
          <div><p className="eyebrow">Administration</p><h1>Scoring and leaderboard</h1></div>
          <div className="field">
            <label htmlFor="score-event">Event</label>
            <select id="score-event" value={eventSlug} onChange={(e) => { setEventSlug(e.target.value); void loadBoard(e.target.value); }}>
              {events.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}
            </select>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {reconcile && <div className="alert alert-success" role="status">{reconcile}</div>}
        {frozen && <p className="hint">Scoreboard freeze is active. This internal live view is visible only to authorised administrators.</p>}
        {permissions.has("leaderboard.manage") && events.find((item) => item.slug === eventSlug) && (
          <section className="section-block panel">
            <h2>Event result controls</h2>
            <div className="row-actions">
              <button
                className="button button-secondary"
                type="button"
                onClick={async () => {
                  const current = events.find((item) => item.slug === eventSlug);
                  if (!current) return;
                  const reason = window.prompt(current.scoreboard_freeze_enabled ? "Reason to disable scoreboard freeze" : "Reason to enable scoreboard freeze") ?? "";
                  if (!reason) return;
                  try {
                    await api.setScoreboardFreeze(current.id, !current.scoreboard_freeze_enabled, reason);
                    setNotice(current.scoreboard_freeze_enabled ? "Scoreboard freeze disabled." : "Scoreboard freeze enabled. Submissions and scoring continue.");
                    await loadBoard(eventSlug);
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : "Freeze setting could not be changed.");
                  }
                }}
              >
                {events.find((item) => item.slug === eventSlug)?.scoreboard_freeze_enabled ? "Disable scoreboard freeze" : "Enable scoreboard freeze"}
              </button>
              <button
                className="button"
                type="button"
                onClick={async () => {
                  const current = events.find((item) => item.slug === eventSlug);
                  if (!current) return;
                  const reason = window.prompt("Reason to publish final results") ?? "";
                  if (!reason) return;
                  try {
                    await api.publishEventResults(current.id, reason);
                    setNotice("Final results published.");
                    await loadBoard(eventSlug);
                  } catch (err) {
                    setError(err instanceof ApiError ? err.message : "Results could not be published.");
                  }
                }}
              >
                Publish final results
              </button>
            </div>
          </section>
        )}
        <section className="section-block">
          <div className="section-head"><h2>Internal leaderboard</h2><button className="button button-secondary button-small" type="button" onClick={() => void runReconcile()}>Run reconciliation</button></div>
          {rows.length === 0 ? <p className="muted">No approved participants yet.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Rank</th><th>User ID</th><th>Username</th><th>University</th><th>Points</th><th>Solves</th><th>Public</th></tr></thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.rank}>
                      <td>{row.rank}</td><td>{row.user_id}</td><td>@{row.username}</td><td>{row.university.short_name}</td><td>{row.points}</td><td>{row.solves}</td><td>{row.public_listing_opt_out ? "Opted out" : "Listed"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        {permissions.has("scoring.adjust") && (
          <section className="section-block panel">
            <h2>Score adjustment</h2>
            <form className="field-row" onSubmit={adjust}>
              <div className="field"><label htmlFor="adj-user">User ID</label><input id="adj-user" type="number" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })} required /></div>
              <div className="field"><label htmlFor="adj-points">Points (positive or negative)</label><input id="adj-points" type="number" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} required /></div>
              <div className="field"><label htmlFor="adj-reason">Reason</label><input id="adj-reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required /></div>
              <button className="button" type="submit">Submit adjustment</button>
            </form>
            <p className="hint">Adjustments above 10% of the leader score, or any adjustment after results publication, need a different Scoring Administrator to approve.</p>
          </section>
        )}
        {adjustments.length > 0 && (
          <section className="section-block">
            <h2>Adjustment history</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>ID</th><th>User</th><th>Points</th><th>Status</th><th>Reason</th><th></th></tr></thead>
                <tbody>
                  {adjustments.map((item) => (
                    <tr key={item.id}>
                      <td>{item.id}</td><td>{item.user_id}</td><td>{item.points > 0 ? `+${item.points}` : item.points}</td><td>{item.status}</td><td>{item.reason}</td>
                      <td>{item.status === "PENDING" && permissions.has("scoring.adjust") && item.requested_by_id !== session?.user.id && <button className="button button-small" type="button" onClick={() => void approve(item.id)}>Approve</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </PageShell>
    </>
  );
}
