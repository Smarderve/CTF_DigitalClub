import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "@iconify/react";
import cameraIcon from "@iconify-icons/lucide/camera";
import scanLineIcon from "@iconify-icons/lucide/scan-line";
import ticketIcon from "@iconify-icons/lucide/ticket";
import { api, ApiError } from "../../api/client";
import type {
  CheckInListResponse,
  CheckInRecord,
  CheckInResult,
  TicketItem,
  TicketStats,
  University,
} from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import Dialog from "../../components/Dialog";
import ParticipantAvatar from "../../components/ParticipantAvatar";
import { DIGITAL_CLUB_LOGO_TRANSPARENT } from "../../brand";
import { formatDateTime, labelFor, statusClass, ticketStatusLabels } from "../../format";

type CorrectionDialogState = { ticket: TicketItem } | null;

type Outcome = {
  kind: "valid" | "already" | "invalid";
  result: string;
  message: string;
  ticket: TicketItem | null;
};

type RegistryFilters = {
  q: string;
  university: string;
  audience: string;
  date_from: string;
  date_to: string;
};

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
};

const correctionStatusLabels: Record<string, string> = {
  PENDING: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};

const RESULT_LABELS: Record<string, string> = {
  VALID: "Ticket verified",
  ALREADY_CHECKED_IN: "Already verified",
  INVALID_CREDENTIAL: "Invalid QR credential",
  UNKNOWN_TICKET: "Unknown ticket",
  TICKET_REVOKED: "Revoked ticket",
  REVOKED: "Revoked ticket",
  TICKET_INELIGIBLE: "Ineligible ticket",
  INELIGIBLE: "Ineligible ticket",
  WRONG_EVENT: "Different event",
};

// Opaque QR credential formats accepted by the backend.
const TOKEN_PATTERN = /^(?:[A-Za-z0-9_-]{16,64}\.[0-9a-f]{32}|\d+\.[A-Za-z0-9_-]{16,64}\.[0-9a-f]{32})$/;

const EMPTY_FILTERS: RegistryFilters = {
  q: "",
  university: "",
  audience: "",
  date_from: "",
  date_to: "",
};

function resultLabel(result: string) {
  return RESULT_LABELS[result] ?? result.replace(/_/g, " ").toLowerCase();
}

function outcomeKind(result: string): Outcome["kind"] {
  if (result === "VALID") return "valid";
  if (result === "ALREADY_CHECKED_IN") return "already";
  return "invalid";
}

function participantTypeLabel(value?: string | null) {
  if (!value) return "—";
  if (value === "COMPETITOR" || value === "Competitor") return "Challenger";
  if (value === "GUEST" || value === "Guest") return "Guest";
  return value;
}

export default function AdminTicketsPage() {
  const { session } = useAuth();
  const permissions = session?.permissions ?? [];
  const canVerify = permissions.includes("checkin.perform");
  const canManageTickets = permissions.includes("ticket.manage");

  // Shared state
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [stats, setStats] = useState<TicketStats | null>(null);

  // Scanner and manual verification
  const [scanning, setScanning] = useState(false);
  const [cameraNotice, setCameraNotice] = useState("");
  const [manualValue, setManualValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [candidates, setCandidates] = useState<TicketItem[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanLockRef = useRef(false);

  // Verified tickets registry
  const [universities, setUniversities] = useState<University[]>([]);
  const [draftFilters, setDraftFilters] = useState<RegistryFilters>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<RegistryFilters>(EMPTY_FILTERS);
  const [registryPage, setRegistryPage] = useState(1);
  const [registry, setRegistry] = useState<CheckInListResponse | null>(null);
  const [registryLoading, setRegistryLoading] = useState(false);
  const [registryError, setRegistryError] = useState("");
  const [record, setRecord] = useState<CheckInRecord | null>(null);
  const [recordLoading, setRecordLoading] = useState(false);
  const [recordError, setRecordError] = useState("");

  // Ticket issuance and correction management (preserved)
  const [query, setQuery] = useState("");
  const [tickets, setTickets] = useState<TicketItem[]>([]);
  const [corrections, setCorrections] = useState<
    Array<{ id: number; ticket_id: number; reason: string; status: string; replacement_ticket_id: number | null }>
  >([]);
  const [registrationId, setRegistrationId] = useState("");
  const [managementError, setManagementError] = useState("");
  const [correctionDialog, setCorrectionDialog] = useState<CorrectionDialogState>(null);
  const [reason, setReason] = useState("");
  const [dialogBusy, setDialogBusy] = useState(false);
  const [dialogError, setDialogError] = useState("");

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

  const loadStats = async () => {
    try {
      setStats(await api.getTicketStats());
    } catch {
      // The stats cards stay empty if the counters cannot be loaded.
    }
  };

  const loadRegistry = async (pageNum: number, filters: RegistryFilters) => {
    if (!canVerify) return;
    setRegistryLoading(true);
    setRegistryError("");
    try {
      const data = await api.getAdminCheckIns({
        q: filters.q,
        university: filters.university,
        audience: filters.audience,
        date_from: filters.date_from,
        date_to: filters.date_to,
        state: "active",
        page: pageNum,
        page_size: 10,
      });
      setRegistry(data);
      setRegistryPage(data.page);
    } catch (err) {
      setRegistryError(err instanceof ApiError ? err.message : "Verified tickets could not be loaded.");
    } finally {
      setRegistryLoading(false);
    }
  };

  const loadManagement = async (search = query) => {
    if (!canManageTickets) return;
    try {
      const [ticketData, correctionData] = await Promise.all([
        api.getAdminTickets(search),
        api.getTicketCorrections(),
      ]);
      setTickets(ticketData.results);
      setCorrections(correctionData.results);
      setManagementError("");
    } catch (err) {
      setManagementError(err instanceof ApiError ? err.message : "Tickets could not be loaded.");
    }
  };

  useEffect(() => {
    if (canVerify) {
      void loadStats();
      void loadRegistry(1, EMPTY_FILTERS);
      void api
        .getUniversities()
        .then((data) => setUniversities(data.results))
        .catch(() => undefined);
    }
    if (canManageTickets) {
      void loadManagement("");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canVerify, canManageTickets]);

  const refreshAfterVerification = async () => {
    await loadStats();
    await loadRegistry(1, appliedFilters);
    if (canManageTickets) await loadManagement();
  };

  const applySuccess = (response: CheckInResult) => {
    setOutcome({
      kind: "valid",
      result: response.result ?? "VALID",
      message: response.message || "Ticket verified successfully.",
      ticket: response.ticket,
    });
    setCandidates([]);
    setManualValue("");
  };

  const applyFailure = (err: unknown, fallback: string) => {
    if (err instanceof ApiError) {
      const details = err.details ?? {};
      const result = typeof details.result === "string" ? details.result : err.code;
      const ticket = (details.ticket as TicketItem | undefined) ?? null;
      setOutcome({
        kind: outcomeKind(result),
        result,
        message: err.message,
        ticket,
      });
    } else {
      setOutcome({ kind: "invalid", result: "ERROR", message: fallback, ticket: null });
    }
  };

  const verifyTicketById = async (ticketId: number) => {
    setBusy(true);
    setError("");
    try {
      const response = await api.manualCheckIn(ticketId);
      applySuccess(response);
    } catch (err) {
      applyFailure(err, "Ticket verification failed.");
    } finally {
      setBusy(false);
      await refreshAfterVerification();
    }
  };

  const submitManual = async (event: FormEvent) => {
    event.preventDefault();
    const value = manualValue.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    setOutcome(null);
    setCandidates([]);
    try {
      if (TOKEN_PATTERN.test(value)) {
        // QR credential: same backend verification and atomic check-in as the scanner.
        const response = await api.checkIn(value);
        applySuccess(response);
      } else {
        const referenceMatch = value.match(/^TKT-(\d+)$/i);
        let ticketId: number | null = null;
        if (referenceMatch) ticketId = Number(referenceMatch[1]);
        else if (/^\d+$/.test(value)) ticketId = Number(value);
        if (ticketId !== null) {
          // Ticket ID or reference: the backend decides validity and records refusals.
          const response = await api.manualCheckIn(ticketId);
          applySuccess(response);
        } else {
          // Username, email or registration number: resolve, then verify the record.
          const lookup = await api.lookupCheckIn(value);
          if (lookup.results.length === 0) {
            setOutcome({
              kind: "invalid",
              result: "UNKNOWN_TICKET",
              message: "This ticket was not found.",
              ticket: null,
            });
          } else if (lookup.results.length === 1) {
            const response = await api.manualCheckIn(lookup.results[0].id);
            applySuccess(response);
          } else {
            setCandidates(lookup.results);
          }
        }
      }
    } catch (err) {
      applyFailure(err, "Ticket verification failed.");
    } finally {
      setBusy(false);
      await refreshAfterVerification();
    }
  };

  const submitToken = async (rawToken: string) => {
    const value = rawToken.trim();
    if (!value || busy) return;
    setBusy(true);
    setError("");
    setOutcome(null);
    setCandidates([]);
    try {
      const response = await api.checkIn(value);
      applySuccess(response);
    } catch (err) {
      applyFailure(err, "Ticket verification failed.");
    } finally {
      setBusy(false);
      await refreshAfterVerification();
    }
  };

  const startScan = async () => {
    setCameraNotice("");
    setError("");
    if (!canVerify) return;
    if (!("BarcodeDetector" in window)) {
      setCameraNotice(
        "Camera QR detection is not supported in this browser. Use manual ticket verification below.",
      );
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraNotice("Camera access is not available here. Use manual ticket verification below.");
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
        "Camera permission was denied or the camera is unavailable. Use manual ticket verification below.",
      );
    }
  };

  const applyFilters = async (event: FormEvent) => {
    event.preventDefault();
    setAppliedFilters(draftFilters);
    await loadRegistry(1, draftFilters);
  };

  const resetFilters = async () => {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    await loadRegistry(1, EMPTY_FILTERS);
  };

  const openRecord = async (id: number) => {
    setRecord(null);
    setRecordError("");
    setRecordLoading(true);
    try {
      setRecord(await api.getAdminCheckIn(id));
    } catch (err) {
      setRecordError(err instanceof ApiError ? err.message : "Verification record could not be loaded.");
    } finally {
      setRecordLoading(false);
    }
  };

  const searchTickets = async (event: FormEvent) => {
    event.preventDefault();
    await loadManagement(query);
  };

  const reissue = async (event: FormEvent) => {
    event.preventDefault();
    setNotice("");
    setManagementError("");
    try {
      await api.reissueTicket(Number(registrationId));
      setNotice("New ticket issued and the old unchecked-in ticket revoked.");
      setRegistrationId("");
      await loadManagement();
      await loadStats();
    } catch (err) {
      setManagementError(err instanceof ApiError ? err.message : "Ticket could not be reissued.");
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
      await loadManagement();
    } catch (err) {
      setDialogError(err instanceof ApiError ? err.message : "Correction could not be requested.");
    } finally {
      setDialogBusy(false);
    }
  };

  const approveCorrection = async (id: number) => {
    setNotice("");
    setManagementError("");
    try {
      await api.approveTicketCorrection(id);
      setNotice("Correction approved. A replacement ticket was issued; the original check-in record remains.");
      await loadManagement();
      await loadStats();
    } catch (err) {
      setManagementError(err instanceof ApiError ? err.message : "Correction could not be approved.");
    }
  };

  const ticket = outcome?.ticket ?? null;
  const checkin = ticket?.check_in ?? null;
  const verifiedAt =
    ticket?.checked_in_at ?? checkin?.checked_in_at ?? null;
  const operatorName = checkin?.operator_name ?? "";
  const hasAnyTicketAccess = canVerify || canManageTickets;

  return (
    <div className="admin-page">
      <div className="section-head" data-tour="admin-tickets">
        <div>
          <p className="eyebrow">Venue operations</p>
          <h1>
            <Icon icon={ticketIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Ticket management
          </h1>
          <p className="hint">
            Scan participant QR codes or verify a ticket ID. The backend makes every verification decision.
          </p>
        </div>
      </div>

      {notice && (
        <div className="alert alert-success" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}

      {!hasAnyTicketAccess && (
        <div className="alert alert-error" role="alert">
          You do not have permission to manage or verify tickets.
        </div>
      )}

      {stats && (
        <div className="admin-grid cols-3" aria-label="Ticket statistics">
          <div className="admin-card admin-stat">
            <span className="label">Total tickets issued</span>
            <strong className="value">{stats.issued}</strong>
          </div>
          <div className="admin-card admin-stat">
            <span className="label">Verified / scanned</span>
            <strong className="value">{stats.verified}</strong>
          </div>
          <div className="admin-card admin-stat">
            <span className="label">Unverified tickets</span>
            <strong className="value">{stats.unverified}</strong>
          </div>
          <div className="admin-card admin-stat">
            <span className="label">Remaining unverified</span>
            <strong className="value">{stats.remaining}</strong>
          </div>
          <div className="admin-card admin-stat">
            <span className="label">Revoked tickets</span>
            <strong className="value">{stats.revoked}</strong>
          </div>
          <div className="admin-card admin-stat">
            <span className="label">Invalid or rejected attempts</span>
            <strong className="value">{stats.invalid_attempts}</strong>
          </div>
        </div>
      )}

      {canVerify && (
        <div className="ticket-ops">
          <section className="ticket-ops-panel" aria-label="Scan or enter a ticket">
            <div>
              <p className="eyebrow">Verify arrival</p>
              <h2>Scan ticket QR code</h2>
            </div>
            <div className="ticket-scanner-frame">
              <video
                ref={videoRef}
                className={`ticket-scanner-video${scanning ? " is-active" : ""}`}
                muted
                playsInline
                aria-label="Camera preview for QR scanning"
              />
              {!scanning && (
                <div className="ticket-scanner-idle">
                  <img src={DIGITAL_CLUB_LOGO_TRANSPARENT} alt="" width={128} height={86} />
                  <span>Open the camera and point it at the participant ticket QR code.</span>
                </div>
              )}
              <span className="ticket-scanner-corner" aria-hidden="true" />
            </div>
            <div className="row-actions">
              {!scanning ? (
                <button className="button" type="button" onClick={() => void startScan()} disabled={busy}>
                  <Icon icon={cameraIcon as never} width={16} height={16} aria-hidden="true" />
                  Open camera scanner
                </button>
              ) : (
                <button className="button button-secondary" type="button" onClick={stopCamera}>
                  Stop camera
                </button>
              )}
            </div>
            {cameraNotice && (
              <p className="hint" role="status">
                {cameraNotice}
              </p>
            )}

            <form className="ticket-verify-form" onSubmit={submitManual}>
              <label htmlFor="ticket-verify-input">Manual ticket verification</label>
              <span className="hint">
                Enter a ticket ID, reference (for example TKT-000001), username, email or the QR ticket
                identifier. If the camera is unavailable, paste the QR value here.
              </span>
              <div className="ticket-verify-row">
                <input
                  id="ticket-verify-input"
                  value={manualValue}
                  onChange={(event) => setManualValue(event.target.value)}
                  placeholder="Ticket ID, reference or QR identifier"
                  autoComplete="off"
                />
                <button className="button" type="submit" disabled={busy || !manualValue.trim()}>
                  <Icon icon={scanLineIcon as never} width={16} height={16} aria-hidden="true" />
                  {busy ? "Verifying…" : "Verify ticket"}
                </button>
              </div>
            </form>

            {candidates.length > 0 && (
              <div className="ticket-record-grid">
                <p className="hint">Several tickets match. Select the correct participant to verify.</p>
                {candidates.map((item) => (
                  <div key={item.id} className="ticket-result-person">
                    <ParticipantAvatar
                      name={item.full_name ?? item.username ?? "Participant"}
                      src={item.avatar_url}
                      variant={item.avatar_variant}
                      size="sm"
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>{item.full_name ?? item.username}</strong>
                      <span>
                        {item.username} · {item.reference} ·{" "}
                        {participantTypeLabel(item.participant_type ?? item.audience)}
                      </span>
                    </div>
                    <button
                      className="button button-small"
                      type="button"
                      disabled={busy}
                      onClick={() => void verifyTicketById(item.id)}
                    >
                      Verify
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="ticket-ops-panel ticket-result" aria-label="Ticket verification result">
            <div>
              <p className="eyebrow">Verification result</p>
              <h2>
                {outcome
                  ? outcome.kind === "valid"
                    ? "Ticket verified successfully"
                    : outcome.kind === "already"
                      ? "Already verified"
                      : resultLabel(outcome.result)
                  : "Awaiting a ticket"}
              </h2>
            </div>

            {!outcome && (
              <div className="ticket-result-empty">
                <strong>No ticket checked yet</strong>
                <span>Scan a QR code or enter a ticket ID. Participant details appear here.</span>
              </div>
            )}

            {outcome && (
              <>
                <div
                  className={`ticket-result-banner ${
                    outcome.kind === "valid"
                      ? "is-valid"
                      : outcome.kind === "already"
                        ? "is-warning"
                        : "is-invalid"
                  }`}
                  role={outcome.kind === "invalid" ? "alert" : "status"}
                >
                  <div>
                    <strong>
                      {outcome.kind === "valid"
                        ? "Ticket verified successfully"
                        : outcome.kind === "already"
                          ? "This ticket was already verified"
                          : resultLabel(outcome.result)}
                    </strong>
                    <span>
                      {outcome.kind === "valid"
                        ? outcome.message || "Entry is confirmed and the check-in was recorded."
                        : outcome.kind === "already"
                          ? `No new check-in was recorded.${
                              verifiedAt ? ` Previous verification: ${formatDateTime(verifiedAt)}` : ""
                            }${operatorName ? ` · Operator: ${operatorName}` : ""}`
                          : outcome.message}
                    </span>
                  </div>
                </div>

                {ticket && (
                  <>
                    <div className="ticket-result-person">
                      <ParticipantAvatar
                        name={ticket.full_name ?? ticket.username ?? "Participant"}
                        src={ticket.avatar_url}
                        variant={ticket.avatar_variant}
                        size="lg"
                        alt={`${ticket.full_name ?? "Participant"} photo`}
                      />
                      <div style={{ minWidth: 0 }}>
                        <strong>{ticket.full_name ?? "—"}</strong>
                        <span>
                          @{ticket.username ?? "—"} ·{" "}
                          {participantTypeLabel(ticket.participant_type ?? ticket.audience)}
                        </span>
                      </div>
                    </div>

                    <dl className="ticket-result-grid">
                      <div>
                        <dt>Full name</dt>
                        <dd>{ticket.full_name ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Username</dt>
                        <dd>{ticket.username ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Email address</dt>
                        <dd>{ticket.email ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Phone number</dt>
                        <dd>{ticket.phone_number ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>University or institution</dt>
                        <dd>{ticket.university_name ?? ticket.university ?? "—"}</dd>
                      </div>
                      <div>
                        <dt>Participant type</dt>
                        <dd>{participantTypeLabel(ticket.participant_type ?? ticket.audience)}</dd>
                      </div>
                      <div>
                        <dt>Ticket ID</dt>
                        <dd>{ticket.reference}</dd>
                      </div>
                      <div>
                        <dt>Ticket issuance status</dt>
                        <dd>{labelFor(ticketStatusLabels, ticket.ticket_status ?? ticket.status)}</dd>
                      </div>
                      <div>
                        <dt>Verification status</dt>
                        <dd>
                          {ticket.check_in_status ??
                            (ticket.checked_in_at || ticket.status === "CHECKED_IN"
                              ? "Checked in"
                              : "Not checked in")}
                        </dd>
                      </div>
                      <div>
                        <dt>Verified at</dt>
                        <dd>{verifiedAt ? formatDateTime(verifiedAt) : "—"}</dd>
                      </div>
                      <div>
                        <dt>Verified by</dt>
                        <dd>{operatorName || "—"}</dd>
                      </div>
                      <div>
                        <dt>Verification method</dt>
                        <dd>{checkin?.method ? checkin.method.replace(/_/g, " ") : "—"}</dd>
                      </div>
                    </dl>

                    {ticket.qr_svg && (
                      <div className="ticket-result-qr">
                        <div
                          role="img"
                          aria-label={`QR code for ${ticket.reference}`}
                          dangerouslySetInnerHTML={{ __html: ticket.qr_svg }}
                        />
                        <div className="ticket-result-qr-meta">
                          <strong>{ticket.reference}</strong>
                          <span>{ticket.event?.name ?? ""}</span>
                          <span>
                            Status: {labelFor(ticketStatusLabels, ticket.ticket_status ?? ticket.status)}
                          </span>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {canVerify && (
        <section className="section-block" aria-label="Verified tickets registry">
          <div className="section-head">
            <div>
              <p className="eyebrow">Arrival registry</p>
              <h2>Verified tickets</h2>
            </div>
            <span className="muted">
              {registry ? `${registry.count} verified ticket${registry.count === 1 ? "" : "s"}` : ""}
            </span>
          </div>

          <form className="ticket-registry-filters" onSubmit={applyFilters}>
            <label className="admin-field">
              Name, username, ticket ID or email
              <input
                className="admin-input"
                value={draftFilters.q}
                onChange={(event) => setDraftFilters({ ...draftFilters, q: event.target.value })}
                placeholder="Search verified tickets"
              />
            </label>
            <label className="admin-field">
              University
              <select
                className="admin-select"
                value={draftFilters.university}
                onChange={(event) => setDraftFilters({ ...draftFilters, university: event.target.value })}
              >
                <option value="">All universities</option>
                {universities.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.short_name} · {item.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="admin-field">
              Participant type
              <select
                className="admin-select"
                value={draftFilters.audience}
                onChange={(event) => setDraftFilters({ ...draftFilters, audience: event.target.value })}
              >
                <option value="">All types</option>
                <option value="COMPETITOR">Challenger</option>
                <option value="GUEST">Guest</option>
              </select>
            </label>
            <label className="admin-field">
              Verified from
              <input
                className="admin-input"
                type="date"
                value={draftFilters.date_from}
                onChange={(event) => setDraftFilters({ ...draftFilters, date_from: event.target.value })}
              />
            </label>
            <label className="admin-field">
              Verified to
              <input
                className="admin-input"
                type="date"
                value={draftFilters.date_to}
                onChange={(event) => setDraftFilters({ ...draftFilters, date_to: event.target.value })}
              />
            </label>
            <div className="row-actions">
              <button className="admin-button primary" type="submit">
                Apply filters
              </button>
              <button className="admin-button" type="button" onClick={() => void resetFilters()}>
                Reset
              </button>
            </div>
          </form>

          {registryError && (
            <div className="alert alert-error" role="alert">
              {registryError}
            </div>
          )}

          {registryLoading ? (
            <div className="admin-loading">Loading verified tickets…</div>
          ) : !registry || registry.results.length === 0 ? (
            <div className="admin-empty">No verified tickets match these filters.</div>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Participant</th>
                    <th>University</th>
                    <th>Type</th>
                    <th>Ticket ID</th>
                    <th>Verified at</th>
                    <th>Verified by</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {registry.results.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <div className="ticket-result-person" style={{ padding: 0, border: 0, background: "none" }}>
                          <ParticipantAvatar name={item.full_name || item.username} src={item.avatar_url} variant={item.avatar_variant} size="sm" />
                          <div>
                            <strong>{item.full_name}</strong>
                            <span>
                              {item.username} · {item.email}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td>{item.university_name || item.university || "—"}</td>
                      <td>{participantTypeLabel(item.participant_type ?? item.audience)}</td>
                      <td>{item.ticket_reference}</td>
                      <td>{formatDateTime(item.checked_in_at)}</td>
                      <td>{item.operator_name || "—"}</td>
                      <td>
                        <button
                          className="admin-button"
                          type="button"
                          onClick={() => void openRecord(item.id)}
                        >
                          View record
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {registry && registry.pages > 1 && (
            <div className="ticket-registry-pagination">
              <span>
                Page {registry.page} of {registry.pages} · {registry.count} records
              </span>
              <div className="row-actions">
                <button
                  className="admin-button"
                  type="button"
                  disabled={registryLoading || registry.page <= 1}
                  onClick={() => void loadRegistry(registry.page - 1, appliedFilters)}
                >
                  Previous
                </button>
                <button
                  className="admin-button"
                  type="button"
                  disabled={registryLoading || registry.page >= registry.pages}
                  onClick={() => void loadRegistry(registry.page + 1, appliedFilters)}
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {canManageTickets && (
        <>
          {managementError && (
            <div className="alert alert-error" role="alert">
              {managementError}
            </div>
          )}
          <div className="split-layout">
            <section className="panel">
              <h2>Search tickets</h2>
              <form className="stack-form" onSubmit={searchTickets}>
                <div className="field">
                  <label htmlFor="ticket-search">Username, email, full name, registration ID or reference</label>
                  <input id="ticket-search" value={query} onChange={(e) => setQuery(e.target.value)} />
                </div>
                <div>
                  <button className="button button-secondary" type="submit">
                    Search tickets
                  </button>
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
                  <input
                    id="reissue-registration"
                    type="number"
                    value={registrationId}
                    onChange={(e) => setRegistrationId(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <button className="button" type="submit">
                    Reissue ticket
                  </button>
                </div>
              </form>
            </section>
          </div>

          <section className="section-block">
            <div className="section-head">
              <h2>Tickets</h2>
              <span className="muted">
                {tickets.length} result{tickets.length === 1 ? "" : "s"}
              </span>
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
                    {tickets.map((item) => (
                      <tr key={item.id}>
                        <td>{item.reference}</td>
                        <td>{item.username}</td>
                        <td>{item.university}</td>
                        <td>
                          <span className={statusClass(item.status)}>
                            {labelFor(ticketStatusLabels, item.status)}
                          </span>
                        </td>
                        <td>{formatDateTime(item.issued_at)}</td>
                        <td>
                          {item.status === "CHECKED_IN" && (
                            <button
                              className="button button-secondary button-small"
                              type="button"
                              onClick={() => openCorrection(item)}
                            >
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
                            <button
                              className="button button-small"
                              type="button"
                              onClick={() => void approveCorrection(item.id)}
                            >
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
        </>
      )}

      <Dialog
        open={recordLoading || record !== null || recordError !== ""}
        title="Verification record"
        description={record ? `${record.ticket_reference} · ${record.full_name}` : undefined}
        onClose={() => {
          setRecord(null);
          setRecordError("");
        }}
      >
        {recordLoading && <p className="hint">Loading verification record…</p>}
        {recordError && (
          <div className="alert alert-error" role="alert">
            {recordError}
          </div>
        )}
        {record && (
          <div className="ticket-record-grid">
            <div className="ticket-result-banner is-valid">
              <div>
                <strong>Verified ticket</strong>
                <span>
                  {formatDateTime(record.checked_in_at)}
                  {record.operator_name ? ` · ${record.operator_name}` : ""}
                  {record.reversed_at ? ` · Reversed ${formatDateTime(record.reversed_at)}` : ""}
                </span>
              </div>
            </div>
            <div className="ticket-result-person">
              <ParticipantAvatar name={record.full_name || record.username} src={record.avatar_url} variant={record.avatar_variant} size="lg" />
              <div>
                <strong>{record.full_name}</strong>
                <span>
                  @{record.username} · {participantTypeLabel(record.participant_type ?? record.audience)}
                </span>
              </div>
            </div>
            <dl className="ticket-result-grid">
              <div>
                <dt>Full name</dt>
                <dd>{record.full_name || "—"}</dd>
              </div>
              <div>
                <dt>Username</dt>
                <dd>{record.username || "—"}</dd>
              </div>
              <div>
                <dt>Email address</dt>
                <dd>{record.email || "—"}</dd>
              </div>
              <div>
                <dt>Phone number</dt>
                <dd>{record.phone_number || "—"}</dd>
              </div>
              <div>
                <dt>University or institution</dt>
                <dd>{record.university_name || record.university || "—"}</dd>
              </div>
              <div>
                <dt>Participant type</dt>
                <dd>{participantTypeLabel(record.participant_type ?? record.audience)}</dd>
              </div>
              <div>
                <dt>Ticket ID</dt>
                <dd>{record.ticket_reference}</dd>
              </div>
              <div>
                <dt>Ticket issuance status</dt>
                <dd>{labelFor(ticketStatusLabels, record.ticket_status ?? "CHECKED_IN")}</dd>
              </div>
              <div>
                <dt>Verification status</dt>
                <dd>{record.check_in_status ?? (record.active ? "Checked in" : "Reversed")}</dd>
              </div>
              <div>
                <dt>Verified at</dt>
                <dd>{formatDateTime(record.checked_in_at)}</dd>
              </div>
              <div>
                <dt>Verified by (operator)</dt>
                <dd>{record.operator_name || "—"}</dd>
              </div>
              <div>
                <dt>Verification method</dt>
                <dd>{record.method ? record.method.replace(/_/g, " ") : "—"}</dd>
              </div>
              {record.notes && (
                <div>
                  <dt>Notes</dt>
                  <dd>{record.notes}</dd>
                </div>
              )}
              {record.reversed_at && (
                <div>
                  <dt>Reversed</dt>
                  <dd>
                    {formatDateTime(record.reversed_at)}
                    {record.reversed_by_name ? ` · ${record.reversed_by_name}` : ""}
                    {record.reversal_reason ? ` · ${record.reversal_reason}` : ""}
                  </dd>
                </div>
              )}
            </dl>
            {record.qr_svg && (
              <div className="ticket-result-qr">
                <div
                  role="img"
                  aria-label={`QR code for ${record.ticket_reference}`}
                  dangerouslySetInnerHTML={{ __html: record.qr_svg }}
                />
                <div className="ticket-result-qr-meta">
                  <strong>{record.ticket_reference}</strong>
                  <span>{record.full_name}</span>
                  <span>Registration #{record.registration_id}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </Dialog>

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
          {dialogError && (
            <div className="alert alert-error" role="alert">
              {dialogError}
            </div>
          )}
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
  );
}
