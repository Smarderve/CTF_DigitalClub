import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { TicketItem } from "../api/types";
import { formatDateTime, labelFor, statusClass, ticketStatusLabels } from "../format";
import { PageShell, TopBar } from "../components/Layout";
import { useAuth } from "../auth/AuthContext";

export default function TicketPage() {
  const { session } = useAuth();
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await api.getMyTickets();
        if (cancelled) return;
        setTickets(data.results);
        setMessage(data.message ?? "");
        setError("");
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Ticket could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    // Ticket status can change at the venue check-in desk, so keep a quiet refresh.
    const timer = window.setInterval(() => void load(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const active = tickets.find((item) => item.status === "ACTIVE" && item.qr_svg);

  return (
    <>
      <TopBar />
      <PageShell>
        <div className="section-head">
          <div>
            <p className="eyebrow">Venue entry</p>
            <h1>My ticket</h1>
          </div>
          <Link className="button button-secondary" to="/">
            Back to dashboard
          </Link>
        </div>
        {loading && <p role="status" className="muted">Loading ticket…</p>}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {!loading && !error && tickets.length === 0 && (
          <div className="empty-state">
            {message || "Your ticket becomes available after your registration is approved."}
          </div>
        )}
        {active && (
          <section className="panel ticket-panel" aria-label="Active ticket">
            <div>
              <p className="eyebrow">Active ticket</p>
              <h2>{active.reference}</h2>
              <p style={{ marginTop: 4 }}>{active.event.name}</p>
              <p className="hint" style={{ marginTop: 10 }}>
                Show this QR code at the venue check-in desk. Do not share your ticket code.
              </p>
              <p className="hint">Issued: {formatDateTime(active.issued_at)}</p>
              {active.replacement_of_id && (
                <p className="hint">Replacement for ticket #{active.replacement_of_id}</p>
              )}
              {active.checked_in_at && (
                <p className="alert alert-success" style={{ marginTop: 12, marginBottom: 0 }}>
                  Checked in at {formatDateTime(active.checked_in_at)}.
                </p>
              )}
            </div>
            <div className="ticket-qr" aria-label="Ticket QR code" dangerouslySetInnerHTML={{ __html: active.qr_svg ?? "" }} />
          </section>
        )}
        <section className="section-block">
          <div className="section-head">
            <h2>Ticket history</h2>
            <span className="muted">{tickets.length} ticket{tickets.length === 1 ? "" : "s"}</span>
          </div>
          {tickets.length === 0 ? (
            <div className="empty-state">Tickets you receive appear here with their status and check-in time.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Event</th>
                    <th>Status</th>
                    <th>Issued</th>
                    <th>Checked in</th>
                  </tr>
                </thead>
                <tbody>
                  {tickets.map((item) => (
                    <tr key={item.id}>
                      <td>{item.reference}</td>
                      <td>{item.event.name}</td>
                      <td>
                        <span className={statusClass(item.status)}>{labelFor(ticketStatusLabels, item.status)}</span>
                      </td>
                      <td>{formatDateTime(item.issued_at)}</td>
                      <td>{formatDateTime(item.checked_in_at)}</td>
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
