import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Icon } from "@iconify/react";
import trophyIcon from "@iconify-icons/lucide/trophy";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AdminLeaderboardRow, ScoreAdjustmentItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import Dialog from "../../components/Dialog";
import { adjustmentStatusLabels, labelFor, statusClass } from "../../format";

type ReasonDialogState = { kind: "freeze" | "publish"; event: AdminEvent } | null;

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
  const [reasonDialog, setReasonDialog] = useState<ReasonDialogState>(null);
  const [reason, setReason] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");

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

  const refreshEvents = useCallback(async () => {
    try {
      const data = await api.getAdminEvents();
      setEvents(data.results);
      return data.results;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Events could not be loaded.");
      return [];
    }
  }, []);

  useEffect(() => {
    void refreshEvents().then((results) => {
      if (results.length > 0) {
        setEventSlug(results[0].slug);
        void loadBoard(results[0].slug);
      }
    });
    void loadAdjustments();
  }, [loadAdjustments, loadBoard, refreshEvents]);

  const currentEvent = events.find((item) => item.slug === eventSlug) ?? null;

  const adjust = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      const result = await api.createScoreAdjustment({
        event: eventSlug,
        user_id: Number(form.user_id),
        points: Number(form.points),
        reason: form.reason,
      });
      setNotice(
        result.requires_dual_approval
          ? "Adjustment created and waiting for a second Scoring Administrator."
          : "Adjustment applied and audited.",
      );
      setForm({ user_id: "", points: "", reason: "" });
      await loadBoard(eventSlug);
      await loadAdjustments();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Adjustment could not be created.");
    }
  };

  const approve = async (id: number) => {
    setNotice("");
    setError("");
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
      setReconcile(
        result.consistent
          ? `Ledger consistent: ${result.solves} solves and ${result.solve_ledger_entries} ledger entries.`
          : "Ledger mismatch found. Review before publishing results.",
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Reconciliation failed.");
    }
  };

  const openReasonDialog = (kind: "freeze" | "publish", event: AdminEvent) => {
    setReasonDialog({ kind, event });
    setReason("");
    setDialogError("");
  };

  const confirmReasonDialog = async (event: FormEvent) => {
    event.preventDefault();
    if (!reasonDialog) return;
    setDialogBusy(true);
    setDialogError("");
    try {
      if (reasonDialog.kind === "freeze") {
        const next = !reasonDialog.event.scoreboard_freeze_enabled;
        await api.setScoreboardFreeze(reasonDialog.event.id, next, reason.trim());
        setNotice(next ? "Scoreboard freeze enabled. Submissions and scoring continue." : "Scoreboard freeze disabled.");
      } else {
        await api.publishEventResults(reasonDialog.event.id, reason.trim());
        setNotice("Final results published.");
      }
      setReasonDialog(null);
      await refreshEvents();
      await loadBoard(eventSlug);
    } catch (err) {
      setDialogError(err instanceof ApiError ? err.message : "The action could not be completed.");
    } finally {
      setDialogBusy(false);
    }
  };

  return (
    <>
      <div className="admin-page">
        <div className="section-head" data-tour="admin-scoring">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>
              <Icon icon={trophyIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
              Scoring and leaderboard
            </h1>
          </div>
          <div className="field" style={{ marginBottom: 0, minWidth: 220 }}>
            <label htmlFor="score-event">Event</label>
            <select
              id="score-event"
              value={eventSlug}
              onChange={(e) => {
                setEventSlug(e.target.value);
                void loadBoard(e.target.value);
              }}
            >
              {events.map((item) => <option key={item.id} value={item.slug}>{item.name}</option>)}
            </select>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {reconcile && <div className="alert alert-success" role="status">{reconcile}</div>}
        {frozen && (
          <div className="alert alert-warning" role="status">
            Scoreboard freeze is active. This internal live view is visible only to authorised administrators.
          </div>
        )}

        {permissions.has("leaderboard.manage") && currentEvent && (
          <section className="panel">
            <h2>Event result controls</h2>
            <p className="hint" style={{ marginBottom: 12 }}>
              Freezing hides the live board from competitors and guests without stopping submissions or scoring. Publishing final results requires a completed event and a reason.
            </p>
            <div className="row-actions">
              <button
                className="button button-secondary"
                type="button"
                onClick={() => openReasonDialog("freeze", currentEvent)}
              >
                {currentEvent.scoreboard_freeze_enabled ? "Disable scoreboard freeze" : "Enable scoreboard freeze"}
              </button>
              <button className="button" type="button" onClick={() => openReasonDialog("publish", currentEvent)}>
                Publish final results
              </button>
            </div>
          </section>
        )}

        <section className="section-block">
          <div className="section-head">
            <h2>Internal leaderboard</h2>
            <button className="button button-secondary button-small" type="button" onClick={() => void runReconcile()}>
              Run reconciliation
            </button>
          </div>
          {rows.length === 0 ? (
            <div className="empty-state">No approved participants yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="num">Rank</th>
                    <th>Participant</th>
                    <th>University</th>
                    <th className="num">Points</th>
                    <th className="num">Solves</th>
                    <th>Public listing</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.rank}-${row.username}`}>
                      <td className="num">{row.rank}</td>
                      <td>
                        @{row.username}
                        <div className="cell-sub">User ID {row.user_id}</div>
                      </td>
                      <td>{row.university.short_name}</td>
                      <td className="num">{row.points}</td>
                      <td className="num">{row.solves}</td>
                      <td>{row.public_listing_opt_out ? "Opted out" : "Listed"}</td>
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
            <form className="stack-form" onSubmit={adjust}>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="adj-user">User ID</label>
                  <input id="adj-user" type="number" value={form.user_id} onChange={(e) => setForm({ ...form, user_id: e.target.value })} required />
                </div>
                <div className="field">
                  <label htmlFor="adj-points">Points (positive or negative)</label>
                  <input id="adj-points" type="number" value={form.points} onChange={(e) => setForm({ ...form, points: e.target.value })} required />
                </div>
                <div className="field">
                  <label htmlFor="adj-reason">Reason</label>
                  <input id="adj-reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required />
                </div>
              </div>
              <p className="hint">
                Adjustments above 10% of the leader score, or any adjustment after results publication, need a different Scoring Administrator to approve.
              </p>
              <div style={{ marginTop: 10 }}>
                <button className="button" type="submit">Submit adjustment</button>
              </div>
            </form>
          </section>
        )}

        {adjustments.length > 0 && (
          <section className="section-block">
            <h2>Adjustment history</h2>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>User</th>
                    <th className="num">Points</th>
                    <th>Status</th>
                    <th>Reason</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {adjustments.map((item) => (
                    <tr key={item.id}>
                      <td>{item.id}</td>
                      <td>{item.user_id}</td>
                      <td className="num">{item.points > 0 ? `+${item.points}` : item.points}</td>
                      <td>
                        <span className={statusClass(item.status)}>{labelFor(adjustmentStatusLabels, item.status)}</span>
                      </td>
                      <td>{item.reason}</td>
                      <td>
                        {item.status === "PENDING" &&
                          permissions.has("scoring.adjust") &&
                          item.requested_by_id !== session?.user.id && (
                            <button className="button button-small" type="button" onClick={() => void approve(item.id)}>
                              Approve
                            </button>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <Dialog
          open={reasonDialog !== null}
          title={
            reasonDialog?.kind === "freeze"
              ? reasonDialog.event.scoreboard_freeze_enabled
                ? "Disable scoreboard freeze"
                : "Enable scoreboard freeze"
              : "Publish final results"
          }
          description={
            reasonDialog?.kind === "publish"
              ? "Published results become final for participants and guests. This action is recorded in the audit log."
              : "The reason is recorded in the audit log."
          }
          onClose={() => setReasonDialog(null)}
        >
          <form className="stack-form" onSubmit={confirmReasonDialog}>
            {dialogError && <div className="alert alert-error" role="alert">{dialogError}</div>}
            <div className="field">
              <label htmlFor="reason-input">Reason</label>
              <textarea
                id="reason-input"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
                placeholder="Explain why this change is needed"
              />
            </div>
            <div className="dialog-actions">
              <button className="button button-secondary" type="button" onClick={() => setReasonDialog(null)}>
                Cancel
              </button>
              <button className="button" type="submit" disabled={dialogBusy || !reason.trim()}>
                {dialogBusy ? "Applying…" : "Confirm"}
              </button>
            </div>
          </form>
        </Dialog>
      </div>
    </>
  );
}
