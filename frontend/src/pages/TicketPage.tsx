import { useEffect, useState } from "react";
import { api, ApiError } from "../api/client";
import type { TicketEligibility, TicketItem } from "../api/types";
import AppShell from "../components/AppShell";
import { triggerDownload } from "../certificateDesign";

export default function TicketPage() {
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [eligibility, setEligibility] = useState<TicketEligibility | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await api.getMyTickets();
        if (cancelled) return;
        setTickets(data.results);
        setEligibility(data.eligibility ?? null);
        setMessage(data.message ?? "");
        setError("");
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Ticket could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const active = tickets.find((item) => item.status === "ACTIVE" && (item.qr_svg || item.qr_png_url));

  const downloadQr = async () => {
    if (!active) return;
    setDownloading(true);
    setDownloadError("");
    try {
      const { blob, filename } = await api.downloadTicketQr(active.id);
      triggerDownload(blob, filename);
    } catch (err) {
      setDownloadError(err instanceof ApiError ? err.message : "The QR code could not be downloaded.");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>Tickets</h1>
      </header>

      {loading && (
        <p className="ctf-muted" role="status">
          Loading ticket…
        </p>
      )}
      {!loading && error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!loading && !error && eligibility && !eligibility.email_verified && (
        <section className="ctf-card ctf-ticket-gate" aria-label="Ticket email verification">
          <div className="ctf-card-body">
            <h2 className="ctf-ticket-gate-title">Email verification required</h2>
            <p className="ctf-card-copy ctf-ticket-gate-copy">
              {message || "Verify your email address to view your ticket. Email verification is not yet available."}
            </p>
            <ul className="ctf-eligibility-list">
              <li>
                <span>Account created</span>
                <strong className="ctf-eligibility-done">Complete</strong>
              </li>
              <li>
                <span>Email verified</span>
                <strong className="ctf-eligibility-pending">Pending — email service not yet configured</strong>
              </li>
              <li>
                <span>Ticket eligible for display</span>
                <strong className="ctf-eligibility-pending">Waiting for email verification</strong>
              </li>
            </ul>
          </div>
        </section>
      )}

      {!loading && !error && eligibility && eligibility.email_verified && !eligibility.ticket_eligible && (
        <section className="ctf-card ctf-ticket-gate" aria-label="Ticket eligibility">
          <div className="ctf-card-body">
            <h2 className="ctf-ticket-gate-title">Ticket not yet available</h2>
            <p className="ctf-card-copy ctf-ticket-gate-copy">
              {message || "Tickets become available after registration approval."}
            </p>
          </div>
        </section>
      )}

      {!loading && !error && eligibility && eligibility.ticket_eligible && active && (
        <section className="ctf-card ctf-ticket-card" aria-label="Competition ticket">
          <div className="ctf-card-body">
            <h2 className="ctf-ticket-event">{active.event.name}</h2>
            {active.qr_svg ? (
              <div
                className="ctf-ticket-qr-image"
                role="img"
                aria-label="Unique competition ticket QR code"
                dangerouslySetInnerHTML={{ __html: active.qr_svg }}
              />
            ) : (
              <img
                className="ctf-ticket-qr-image"
                src={active.qr_png_url}
                alt="Unique competition ticket QR code"
                width={320}
                height={320}
              />
            )}
            <button
              type="button"
              className="button ctf-ticket-download"
              disabled={downloading}
              onClick={() => void downloadQr()}
            >
              {downloading ? "Preparing QR image…" : "Download QR code"}
            </button>
            {downloadError && (
              <p className="field-error" role="alert">
                {downloadError}
              </p>
            )}
          </div>
        </section>
      )}

      {!loading && !error && eligibility && eligibility.ticket_eligible && !active && (
        <div className="empty-state">{message || "Your ticket is not active."}</div>
      )}
    </AppShell>
  );
}
