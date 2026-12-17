import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { TicketItem } from "../api/types";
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
    const timer = window.setInterval(() => void load(), 10000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const active = tickets.find((item) => item.status === "ACTIVE" && item.qr_svg);

  return (
    <>
      <TopBar>
        <Link to="/">Dashboard</Link>
        <span className="nav-session">{session?.user.username ?? session?.user.email}</span>
      </TopBar>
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
        {loading && <p role="status">Loading ticket…</p>}
        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {!loading && !error && tickets.length === 0 && (
          <div className="state-panel">
            <p>{message || "Your ticket becomes available after your registration is approved."}</p>
          </div>
        )}
        {active && (
          <section className="panel ticket-panel">
            <div>
              <p className="eyebrow">Active ticket</p>
              <h2>{active.reference}</h2>
              <p>{active.event.name}</p>
              <p className="hint">Show this QR code at the venue check-in desk. Do not share your ticket code.</p>
              <p className="hint">Issued: {new Date(active.issued_at).toLocaleString()}</p>
              {active.replacement_of_id && <p className="hint">Replacement for ticket #{active.replacement_of_id}</p>}
            </div>
            <div className="ticket-qr" aria-label="Ticket QR code" dangerouslySetInnerHTML={{ __html: active.qr_svg ?? "" }} />
          </section>
        )}
        <section className="section-block">
          <h2>Ticket history</h2>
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
                    <td>{item.status}</td>
                    <td>{new Date(item.issued_at).toLocaleString()}</td>
                    <td>{item.checked_in_at ? new Date(item.checked_in_at).toLocaleString() : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </PageShell>
    </>
  );
}
