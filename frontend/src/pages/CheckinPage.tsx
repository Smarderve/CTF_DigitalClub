import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { CheckInResult, TicketItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { AccessDenied, PageShell, TopBar } from "../components/Layout";
import ParticipantAvatar from "../components/ParticipantAvatar";
import { formatDateTime, labelFor, statusClass, ticketStatusLabels } from "../format";

type Outcome = {
  result: string;
  message: string;
  ticket: TicketItem | null;
  checkedInAt: string | null;
};

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
};

const RESULT_LABELS: Record<string, string> = {
  VALID: "Valid ticket — checked in",
  INVALID_CREDENTIAL: "Invalid QR credential",
  UNKNOWN_TICKET: "Unknown ticket",
  REVOKED: "Revoked ticket",
  TICKET_REVOKED: "Revoked ticket",
  ALREADY_CHECKED_IN: "Already checked in",
  INELIGIBLE: "Ineligible account",
  TICKET_INELIGIBLE: "Ineligible account",
  WRONG_EVENT: "Ticket belongs to a different event",
};

function resultLabel(result: string) {
  return RESULT_LABELS[result] ?? result.replace(/_/g, " ").toLowerCase();
}

export default function CheckinPage() {
  const { session } = useAuth();
  const [token, setToken] = useState("");
  const [query, setQuery] = useState("");
  const [lookup, setLookup] = useState<TicketItem[]>([]);
  const [searched, setSearched] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [cameraNotice, setCameraNotice] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanLockRef = useRef(false);

  const canScan = Boolean(session?.permissions?.includes("checkin.perform"));

  const stopCamera = () => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setScanning(false);
  };

  useEffect(() => stopCamera, []);

  const showApiFailure = (err: unknown, fallback: string) => {
    if (err instanceof ApiError) {
      const details = err.details ?? {};
      const result = typeof details.result === "string" ? details.result : err.code;
      const ticket = (details.ticket as TicketItem | undefined) ?? null;
      const checkedInAt = typeof details.checked_in_at === "string" ? details.checked_in_at : null;
      setOutcome({ result, message: err.message, ticket, checkedInAt });
      setError(err.message);
    } else {
      setOutcome(null);
      setError(fallback);
    }
  };

  const submitToken = async (rawToken: string) => {
    const value = rawToken.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    setOutcome(null);
    try {
      const response = await api.checkIn(value);
      setOutcome({
        result: response.result ?? "VALID",
        message: response.message,
        ticket: response.ticket,
        checkedInAt: response.ticket.checked_in_at ?? null,
      });
      setToken("");
    } catch (err) {
      showApiFailure(err, "Check-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const checkToken = async (event: FormEvent) => {
    event.preventDefault();
    await submitToken(token);
  };

  const search = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setOutcome(null);
    try {
      const response = await api.lookupCheckIn(query);
      setLookup(response.results);
      setSearched(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Lookup failed.");
    }
  };

  const manualCheckIn = async (ticket: TicketItem) => {
    setBusy(true);
    setError("");
    setOutcome(null);
    try {
      const response: CheckInResult = await api.manualCheckIn(ticket.id);
      setOutcome({
        result: response.result ?? "VALID",
        message: response.message,
        ticket: response.ticket,
        checkedInAt: response.ticket.checked_in_at ?? null,
      });
      setLookup(await api.lookupCheckIn(query).then((r) => r.results));
    } catch (err) {
      showApiFailure(err, "Manual check-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const startScan = async () => {
    setCameraNotice("");
    setError("");
    if (!canScan) return;
    if (!("BarcodeDetector" in window)) {
      setCameraNotice(
        "Camera QR detection is not supported in this browser. Use the ticket validation code or manual lookup below.",
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraNotice(
        "Camera access is not available here. Use the ticket validation code or manual lookup below.",
      );
      return;
    }
    stopCamera();
    try {
      setCameraNotice("Requesting camera permission…");
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      const Detector = (
        window as unknown as {
          BarcodeDetector: new (options: { formats: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;
      const detector = new Detector({ formats: ["qr_code"] });
      setScanning(true);
      setCameraNotice("Camera active — point it at the participant QR ticket.");
      scanTimerRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || scanLockRef.current) return;
        try {
          const codes = await detector.detect(video);
          if (codes.length === 0) return;
          scanLockRef.current = true;
          stopCamera();
          setCameraNotice("QR code detected — verifying with the backend…");
          await submitToken(codes[0].rawValue);
        } catch {
          // A single failed frame does not stop the active scanner.
        } finally {
          window.setTimeout(() => {
            scanLockRef.current = false;
          }, 800);
        }
      }, 700);
    } catch {
      stopCamera();
      setCameraNotice(
        "Camera permission was denied or the camera is unavailable. Use the ticket validation code or manual lookup below.",
      );
    }
  };

  if (session && !canScan) {
    return (
      <>
        <TopBar />
        <PageShell>
          <AccessDenied message="Only authorised check-in administrators can open the ticket scanner." />
        </PageShell>
      </>
    );
  }

  const ticket = outcome?.ticket ?? null;
  const valid = outcome?.result === "VALID";

  return (
    <>
      <TopBar />
      <PageShell>
        <div className="section-head">
          <div>
            <p className="eyebrow">Venue operations</p>
            <h1>Check-in scanner</h1>
          </div>
          <Link className="button button-secondary" to="/admin/tickets">
            Ticket management
          </Link>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        {outcome && (
          <section
            className={`panel ctf-scan-result ${valid ? "ctf-scan-result-valid" : "ctf-scan-result-invalid"}`}
            aria-label="Ticket verification result"
          >
            <div className="panel-head">
              <div>
                <p className="eyebrow">Verification result</p>
                <h2>{resultLabel(outcome.result)}</h2>
              </div>
              <span className={`badge ${valid ? "badge-success" : "badge-danger"}`}>
                {valid ? "VALID" : outcome.result}
              </span>
            </div>
            <p>{outcome.message}</p>
            {ticket && (
              <>
                <div className="ctf-scan-avatar">
                  <ParticipantAvatar
                    name={ticket.full_name ?? ticket.username ?? "Participant"}
                    src={ticket.avatar_url}
                    variant={ticket.avatar_variant}
                    size="lg"
                    alt={`${ticket.full_name ?? "Participant"} photo`}
                  />
                </div>
                <dl className="ctf-scan-details">
                <div>
                  <dt>Full name</dt>
                  <dd>{ticket.full_name ?? "—"}</dd>
                </div>
                <div>
                  <dt>Username</dt>
                  <dd>{ticket.username ?? "—"}</dd>
                </div>
                <div>
                  <dt>Email</dt>
                  <dd>{ticket.email ?? "—"}</dd>
                </div>
                <div>
                  <dt>Phone number</dt>
                  <dd>{ticket.phone_number ?? "—"}</dd>
                </div>
                <div>
                  <dt>University</dt>
                  <dd>{ticket.university_name ?? ticket.university ?? "—"}</dd>
                </div>
                <div>
                  <dt>Participation category</dt>
                  <dd>{ticket.participation_category ?? ticket.audience ?? "—"}</dd>
                </div>
                <div>
                  <dt>Ticket status</dt>
                  <dd>
                    {labelFor(ticketStatusLabels, ticket.status)} · {ticket.reference}
                  </dd>
                </div>
                <div>
                  <dt>Check-in status</dt>
                  <dd>
                    {ticket.check_in_status ?? (ticket.checked_in_at ? "Checked in" : "Not checked in")}
                    {outcome.checkedInAt || ticket.checked_in_at
                      ? ` · ${formatDateTime(outcome.checkedInAt ?? ticket.checked_in_at)}`
                      : ""}
                  </dd>
                </div>
                </dl>
              </>
            )}
          </section>
        )}

        <div className="split-layout">
          <section className="panel">
            <h2>Scan ticket QR code</h2>
            <p className="hint" style={{ marginBottom: 12 }}>
              Camera permission is requested when you start the scanner. Each ticket can be checked in once.
            </p>
            <video
              ref={videoRef}
              className={`ctf-scanner-video${scanning ? " active" : ""}`}
              muted
              playsInline
              aria-label="Camera preview for QR scanning"
            />
            <div className="row-actions" style={{ marginTop: 12 }}>
              {!scanning ? (
                <button className="button" type="button" onClick={() => void startScan()} disabled={busy}>
                  Open camera scanner
                </button>
              ) : (
                <button className="button button-secondary" type="button" onClick={stopCamera}>
                  Stop camera
                </button>
              )}
            </div>
            {cameraNotice && (
              <p className="hint" role="status" style={{ marginTop: 10 }}>
                {cameraNotice}
              </p>
            )}

            <h3 style={{ marginTop: 22 }}>Manual credential entry</h3>
            <p className="hint" style={{ marginBottom: 12 }}>
              If the camera is unavailable, paste the ticket validation credential supplied by the participant.
            </p>
            <form className="stack-form" onSubmit={checkToken}>
              <div className="field">
                <label htmlFor="ticket-token">Ticket validation code</label>
                <input
                  id="ticket-token"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  required
                  autoComplete="off"
                />
              </div>
              <button className="button" type="submit" disabled={busy || !token.trim()}>
                {busy ? "Checking…" : "Verify and check in"}
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>Manual participant lookup</h2>
            <p className="hint" style={{ marginBottom: 12 }}>
              Find a ticket by reference, username, email or registration ID.
            </p>
            <form className="stack-form" onSubmit={search}>
              <div className="field">
                <label htmlFor="checkin-query">Ticket reference, username, email or registration ID</label>
                <input id="checkin-query" value={query} onChange={(e) => setQuery(e.target.value)} required />
              </div>
              <button className="button button-secondary" type="submit">
                Search tickets
              </button>
            </form>
            {searched && lookup.length === 0 && (
              <div className="empty-state" style={{ marginTop: 14 }}>
                No matching tickets found.
              </div>
            )}
            {lookup.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 14 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Participant</th>
                      <th>Category</th>
                      <th>Status</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lookup.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div className="ctf-scan-lookup-person">
                            <ParticipantAvatar
                              name={item.full_name ?? item.username ?? "Participant"}
                              src={item.avatar_url}
                              variant={item.avatar_variant}
                              size="sm"
                            />
                            <div>
                              {item.full_name ?? item.username}
                              <div className="cell-sub">
                                {item.username} · {item.email ?? ""}
                              </div>
                              <div className="cell-sub">
                                {item.phone_number ? `${item.phone_number} · ` : ""}
                                {item.university ?? item.university_name ?? ""} · {item.reference}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>{item.participation_category ?? item.audience ?? "—"}</td>
                        <td>
                          <span className={statusClass(item.status)}>
                            {labelFor(ticketStatusLabels, item.status)}
                          </span>
                          <div className="cell-sub">{item.check_in_status ?? "Not checked in"}</div>
                        </td>
                        <td>
                          {item.status === "ACTIVE" && (
                            <button
                              className="button button-small"
                              type="button"
                              disabled={busy}
                              onClick={() => void manualCheckIn(item)}
                            >
                              Check in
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
        </div>
      </PageShell>
    </>
  );
}
