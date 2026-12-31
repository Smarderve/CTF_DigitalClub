import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import downloadIcon from "@iconify-icons/lucide/download";
import ticketIcon from "@iconify-icons/lucide/ticket";
import { api, ApiError } from "../api/client";
import type { TicketEligibility, TicketItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import ParticipantAvatar from "../components/ParticipantAvatar";
import { downloadTicketPdf, downloadTicketPng } from "../ticketDesign";

export default function TicketPage() {
  const { session } = useAuth();
  const tourTarget = session?.user.account_category === "GUEST" ? "guest-ticket" : "competitor-ticket";
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [eligibility, setEligibility] = useState<TicketEligibility | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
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

  const downloadPng = async () => {
    if (!active) return;
    setDownloading(true);
    setDownloadError("");
    try {
      const { blob: qrBlob } = await api.downloadTicketQr(active.id);
      await downloadTicketPng(active, qrBlob, `ticket-${active.reference}.png`);
    } catch (err) {
      setDownloadError(err instanceof ApiError ? err.message : "The ticket PNG could not be downloaded.");
    } finally {
      setDownloading(false);
    }
  };

  const downloadPdf = async () => {
    if (!active) return;
    setDownloadingPdf(true);
    setDownloadError("");
    try {
      const { blob: qrBlob } = await api.downloadTicketQr(active.id);
      await downloadTicketPdf(active, qrBlob, `ticket-${active.reference}.pdf`);
    } catch (err) {
      setDownloadError(err instanceof ApiError ? err.message : "The ticket PDF could not be downloaded.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>
          <Icon icon={ticketIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
          Tickets
        </h1>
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

      {!loading && !error && eligibility && !eligibility.ticket_eligible && (
        <section className="ctf-card ctf-ticket-gate" aria-label="Ticket eligibility" data-tour={tourTarget}>
          <div className="ctf-card-body">
            <h2 className="ctf-ticket-gate-title">Ticket not yet available</h2>
            <p className="ctf-card-copy ctf-ticket-gate-copy">
              {message || "Tickets become available after registration approval."}
            </p>
          </div>
        </section>
      )}

      {!loading && !error && eligibility?.ticket_eligible && active && (
        <article className="ctf-ticket" aria-label="Competition ticket" data-tour={tourTarget}>
          <header className="ctf-ticket-head">
            <div>
              <p className="ctf-ticket-brand">KIUT Digital Club · Cyber Competition</p>
              <h2 className="ctf-ticket-event">{active.event.name}</h2>
            </div>
            <span className={`ctf-ticket-status${active.status === "ACTIVE" ? " active" : ""}`}>
              {active.status === "ACTIVE" ? "Active ticket" : active.status.replace(/_/g, " ")}
            </span>
          </header>

          <div className="ctf-ticket-body">
            <div className="ctf-ticket-person">
              <ParticipantAvatar
                name={active.full_name || active.username || "Participant"}
                src={active.avatar_url}
                variant={active.avatar_variant}
                size="lg"
                alt={`${active.full_name ?? "Participant"} photo`}
              />
              <div>
                <h3>{active.full_name ?? active.username ?? "Participant"}</h3>
                <p>
                  @{active.username ?? "participant"}
                  {active.participation_category ? ` · ${active.participation_category}` : ""}
                </p>
              </div>
            </div>

            <dl className="ctf-ticket-details">
              <div>
                <dt>University</dt>
                <dd>{active.university_name ?? active.university ?? "—"}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{active.email ?? "—"}</dd>
              </div>
              <div>
                <dt>Phone number</dt>
                <dd>{active.phone_number ?? "—"}</dd>
              </div>
              <div>
                <dt>Ticket reference</dt>
                <dd className="ctf-ticket-reference">{active.reference}</dd>
              </div>
            </dl>

            <div className="ctf-ticket-qr-block">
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
              <p className="ctf-ticket-scan-note">Scan at the venue check-in desk.</p>
            </div>

            <div className="ctf-ticket-actions">
              <button
                type="button"
                className="button button-secondary ctf-ticket-download"
                disabled={downloading || downloadingPdf}
                onClick={() => void downloadPng()}
              >
                <Icon icon={downloadIcon as never} width={16} height={16} aria-hidden="true" />
                {downloading ? "Preparing QR image…" : "Download ticket PNG"}
              </button>
              <button
                type="button"
                className="button ctf-ticket-download"
                disabled={downloading || downloadingPdf}
                onClick={() => void downloadPdf()}
              >
                <Icon icon={downloadIcon as never} width={16} height={16} aria-hidden="true" />
                {downloadingPdf ? "Preparing ticket PDF…" : "Download ticket PDF"}
              </button>
            </div>
            {downloadError && (
              <p className="field-error" role="alert">
                {downloadError}
              </p>
            )}
          </div>
        </article>
      )}

      {!loading && !error && eligibility?.ticket_eligible && !active && (
        <div className="empty-state">{message || "Your ticket is not active."}</div>
      )}
    </AppShell>
  );
}
