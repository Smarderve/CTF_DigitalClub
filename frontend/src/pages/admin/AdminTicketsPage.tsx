import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import type { TicketItem } from "../../api/types";
import Dialog from "../../components/Dialog";
import { formatDateTime, labelFor, statusClass, ticketStatusLabels } from "../../format";

type CorrectionDialogState = { ticket: TicketItem } | null;

const correctionStatusLabels: Record<string, string> = {
  PENDING: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

export default function AdminTicketsPage() {
  const [query, setQuery] = useState("");
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [ticketStats, setTicketStats] = useState<{ issued: number; verified: number; not_checked_in: number; revoked: number } | null>(null);
  const [corrections, setCorrections] = useState<Array<{ id: number; ticket_id: number; reason: string; status: string; replacement_ticket_id: number | null }>>([]);
  const [registrationId, setRegistrationId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [correctionDialog, setCorrectionDialog] = useState<CorrectionDialogState>(null);
  const [reason, setReason] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");

  const load = async (search = query) => {
    try {
      const [ticketData, correctionData, dashboard] = await Promise.all([
        api.getAdminTickets(search),
        api.getTicketCorrections(),
        api.getAdminDashboard(),
      ]);
      setTickets(ticketData.results);
      setCorrections(correctionData.results);
      setTicketStats(dashboard.tickets);
      setError("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Tickets could not be loaded.");
    }
  };

  useEffect(() => {
    void load("");
  }, []);

  const search = async (event: FormEvent) => {
    event.preventDefault();
    await load(query);
  };

  const reissue = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setError("");
    try {
      await api.reissueTicket(Number(registrationId));
      setNotice("New ticket issued and the old unchecked-in ticket revoked.");
      setRegistrationId("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ticket could not be reissued.");
    }
  };

  const openCorrection = (ticket: TicketItem) => {
    setCorrectionDialog({ ticket });
    setReason("");
    setDialogError("");
  };

  const submitCorrection = async (event: FormEvent) => {
    event.preventDefault();
    if (!correctionDialog) return;
    setDialogBusy(true);
    setDialogError("");
    try {
      await api.requestTicketCorrection(correctionDialog.ticket.id, reason.trim());
      setNotice("Correction requested. A second Super Administrator must approve it.");
      setCorrectionDialog(null);
      await load();
    } catch (err) {
      setDialogError(err instanceof ApiError ? err.message : "Correction could not be requested.");
    } finally {
      setDialogBusy(false);
    }
  };

  const approveCorrection = async (id: number) => {
    setNotice("");
    setError("");
    try {
      await api.approveTicketCorrection(id);
      setNotice("Correction approved. A replacement ticket was issued; the original check-in record remains.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Correction could not be approved.");
    }
  };

  return (
    <>
      <div className="admin-page">
        <div className="section-head">
          <div>
            <p className="eyebrow">Venue operations</p>
            <h1>Ticket management</h1>
          </div>
          <Link className="button button-secondary" to="/checkin">Open check-in desk</Link>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}

        {ticketStats && (
          <div className="stat-grid" style={{ marginBottom: 18 }}>
            <div className="stat-card">
              <span>Total issued</span>
              <strong>{ticketStats.issued}</strong>
            </div>
            <div className="stat-card">
              <span>Verified</span>
              <strong>{ticketStats.verified}</strong>
            </div>
            <div className="stat-card">
              <span>Unverified</span>
              <strong>{ticketStats.not_checked_in}</strong>
            </div>
            <div className="stat-card">
              <span>Revoked</span>
              <strong>{ticketStats.revoked}</strong>
            </div>
          </div>
        )}

        <div className="split-layout">
          <section className="panel">
            <h2>Search tickets</h2>
            <form className="stack-form" onSubmit={search}>
              <div className="field">
                <label htmlFor="ticket-search">Username, email, registration ID or reference</label>
                <input id="ticket-search" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
              <div>
                <button className="button button-secondary" type="submit">Search tickets</button>
              </div>
            </form>
          </section>
          <section className="panel">
            <h2>Reissue ticket</h2>
            <p className="hint" style={{ marginBottom: 10 }}>
              Reissue is possible before check-in only. The old unchecked-in ticket is revoked first.
            </p>
            <form className="stack-form" onSubmit={reissue}>
              <div className="field">
                <label htmlFor="reissue-registration">Registration ID</label>
                <input id="reissue-registration" type="number" value={registrationId} onChange={(e) => setRegistrationId(e.target.value)} required />
              </div>
              <div>
                <button className="button" type="submit">Reissue ticket</button>
              </div>
            </form>
          </section>
        </div>

        <section className="section-block">
          <div className="section-head">
            <h2>Tickets</h2>
            <span className="muted">{tickets.length} result{tickets.length === 1 ? "" : "s"}</span>
          </div>
          {tickets.length === 0 ? (
            <div className="empty-state">No tickets found. Approve a registration to issue one.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Attendee</th>
                    <th>University</th>
                    <th>Status</th>
                    <th>Issued</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id}>
                      <td>{ticket.reference}</td>
                      <td>{ticket.username}</td>
                      <td>{ticket.university}</td>
                      <td>
                        <span className={statusClass(ticket.status)}>{labelFor(ticketStatusLabels, ticket.status)}</span>
                      </td>
                      <td>{formatDateTime(ticket.issued_at)}</td>
                      <td>
                        {ticket.status === "CHECKED_IN" && (
                          <button className="button button-secondary button-small" type="button" onClick={() => openCorrection(ticket)}>
                            Request correction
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

        <section className="section-block">
          <h2>Checked-in corrections</h2>
          {corrections.length === 0 ? (
            <div className="empty-state">No correction requests.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Ticket</th>
                    <th>Reason</th>
                    <th>Status</th>
                    <th>Replacement</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {corrections.map((item) => (
                    <tr key={item.id}>
                      <td>{item.id}</td>
                      <td>{item.ticket_id}</td>
                      <td>{item.reason}</td>
                      <td>
                        <span className={statusClass(item.status)}>
                          {labelFor(correctionStatusLabels, item.status)}
                        </span>
                      </td>
                      <td>{item.replacement_ticket_id ?? "—"}</td>
                      <td>
                        {item.status === "PENDING" && (
                          <button className="button button-small" type="button" onClick={() => void approveCorrection(item.id)}>
                            Approve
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

        <Dialog
          open={correctionDialog !== null}
          title="Request checked-in ticket correction"
          description={
            correctionDialog
              ? `${correctionDialog.ticket.reference} · ${correctionDialog.ticket.username ?? ""}. A second Super Administrator must approve this request.`
              : undefined
          }
          onClose={() => setCorrectionDialog(null)}
        >
          <form className="stack-form" onSubmit={submitCorrection}>
            {dialogError && <div className="alert alert-error" role="alert">{dialogError}</div>}
            <div className="field">
              <label htmlFor="correction-reason">Reason</label>
              <textarea
                id="correction-reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
                placeholder="Explain why the checked-in ticket needs correction"
              />
            </div>
            <div className="dialog-actions">
              <button className="button button-secondary" type="button" onClick={() => setCorrectionDialog(null)}>
                Cancel
              </button>
              <button className="button" type="submit" disabled={dialogBusy || !reason.trim()}>
                {dialogBusy ? "Submitting…" : "Request correction"}
              </button>
            </div>
          </form>
        </Dialog>
      </div>
    </>
  );
}
