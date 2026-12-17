import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../../api/client";
import type { TicketItem } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import AdminNav from "../../components/AdminNav";
import { PageShell, TopBar } from "../../components/Layout";

export default function AdminTicketsPage() {
  const { session } = useAuth();
  const [query, setQuery] = useState("");
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [corrections, setCorrections] = useState<Array<{ id: number; ticket_id: number; reason: string; status: string; replacement_ticket_id: number | null }>>([]);
  const [registrationId, setRegistrationId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const load = async (search = query) => {
    try {
      const [ticketData, correctionData] = await Promise.all([api.getAdminTickets(search), api.getTicketCorrections()]);
      setTickets(ticketData.results);
      setCorrections(correctionData.results);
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
    try {
      await api.reissueTicket(Number(registrationId));
      setNotice("New ticket issued and the old unchecked-in ticket revoked.");
      setRegistrationId("");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ticket could not be reissued.");
    }
  };

  const correct = async (ticketId: number) => {
    const reason = window.prompt("Reason for checked-in ticket correction");
    if (!reason) return;
    try {
      await api.requestTicketCorrection(ticketId, reason);
      setNotice("Correction requested. A second Super Administrator must approve it.");
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Correction could not be requested.");
    }
  };

  const approveCorrection = async (id: number) => {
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
      <TopBar>
        <Link to="/">Account</Link>
        <span className="nav-session">{session?.user.email}</span>
      </TopBar>
      <PageShell>
        <AdminNav />
        <div className="section-head"><div><p className="eyebrow">Venue operations</p><h1>Ticket management</h1></div><Link className="button button-secondary" to="/checkin">Open check-in desk</Link></div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <section className="section-block panel">
          <form className="field-row" onSubmit={search}>
            <div className="field"><label htmlFor="ticket-search">Search by username, email, registration ID or reference</label><input id="ticket-search" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
            <button className="button button-secondary" type="submit">Search tickets</button>
          </form>
          <form className="field-row" onSubmit={reissue}>
            <div className="field"><label htmlFor="reissue-registration">Reissue by registration ID (before check-in only)</label><input id="reissue-registration" type="number" value={registrationId} onChange={(e) => setRegistrationId(e.target.value)} required /></div>
            <button className="button" type="submit">Reissue ticket</button>
          </form>
        </section>
        <section className="section-block">
          <h2>Tickets</h2>
          {tickets.length === 0 ? <p className="muted">No tickets found.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>Reference</th><th>Attendee</th><th>University</th><th>Status</th><th>Issued</th><th></th></tr></thead>
                <tbody>
                  {tickets.map((ticket) => (
                    <tr key={ticket.id}>
                      <td>{ticket.reference}</td><td>{ticket.username}</td><td>{ticket.university}</td><td>{ticket.status}</td><td>{new Date(ticket.issued_at).toLocaleString()}</td>
                      <td>{ticket.status === "CHECKED_IN" && <button className="button button-secondary button-small" type="button" onClick={() => void correct(ticket.id)}>Request correction</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="section-block">
          <h2>Checked-in corrections</h2>
          {corrections.length === 0 ? <p className="muted">No correction requests.</p> : (
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>ID</th><th>Ticket</th><th>Reason</th><th>Status</th><th>Replacement</th><th></th></tr></thead>
                <tbody>
                  {corrections.map((item) => (
                    <tr key={item.id}>
                      <td>{item.id}</td><td>{item.ticket_id}</td><td>{item.reason}</td><td>{item.status}</td><td>{item.replacement_ticket_id ?? "—"}</td>
                      <td>{item.status === "PENDING" && <button className="button button-small" type="button" onClick={() => void approveCorrection(item.id)}>Approve</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </PageShell>
    </>
  );
}
