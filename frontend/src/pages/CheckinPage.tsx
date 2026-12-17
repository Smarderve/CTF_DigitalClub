import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { TicketItem } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AdminNav from "../components/AdminNav";
import { PageShell, TopBar } from "../components/Layout";

export default function CheckinPage() {
  const { session } = useAuth();
  const [token, setToken] = useState("");
  const [query, setQuery] = useState("");
  const [lookup, setLookup] = useState<TicketItem[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const checkToken = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await api.checkIn(token.trim());
      setNotice(`${response.message} ${response.ticket.reference} — ${response.ticket.username ?? ""}`);
      setToken("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Check-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const search = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      const response = await api.lookupCheckIn(query);
      setLookup(response.results);
      if (response.results.length === 0) setNotice("No matching tickets found.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Lookup failed.");
    }
  };

  const manualCheckIn = async (ticket: TicketItem) => {
    setBusy(true);
    setError("");
    try {
      const response = await api.manualCheckIn(ticket.id);
      setNotice(`${response.message} ${response.ticket.reference}`);
      setLookup(await api.lookupCheckIn(query).then((r) => r.results));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Manual check-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const startScan = async () => {
    if (!("BarcodeDetector" in window)) {
      setError("This browser does not support QR scanning. Use the ticket code or manual lookup below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      const video = document.createElement("video");
      video.srcObject = stream;
      await video.play();
      const Detector = (window as unknown as { BarcodeDetector: new (options: { formats: string[] }) => { detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>> } }).BarcodeDetector;
      const detector = new Detector({ formats: ["qr_code"] });
      const scan = window.setInterval(async () => {
        const codes = await detector.detect(video);
        if (codes.length > 0) {
          window.clearInterval(scan);
          stream.getTracks().forEach((track) => track.stop());
          try {
            const response = await api.checkIn(codes[0].rawValue);
            setNotice(`${response.message} ${response.ticket.reference}`);
          } catch (err) {
            setError(err instanceof ApiError ? err.message : "Check-in failed.");
          }
        }
      }, 700);
    } catch {
      setError("Camera could not be started. Use the ticket code or manual lookup.");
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
          <div>
            <p className="eyebrow">Venue operations</p>
            <h1>Check-in desk</h1>
          </div>
        </div>
        {notice && <div className="alert alert-success" role="status">{notice}</div>}
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <div className="split-layout">
          <section className="section-block panel">
            <h2>Scan or paste ticket code</h2>
            <form className="stack-form" onSubmit={checkToken}>
              <div className="field">
                <label htmlFor="ticket-token">Ticket validation code</label>
                <input id="ticket-token" value={token} onChange={(e) => setToken(e.target.value)} required autoComplete="off" />
              </div>
              <div className="row-actions">
                <button className="button" type="submit" disabled={busy || !token.trim()}>{busy ? "Checking…" : "Check in ticket"}</button>
                <button className="button button-secondary" type="button" onClick={() => void startScan()}>Scan QR with camera</button>
              </div>
            </form>
          </section>
          <section className="section-block panel">
            <h2>Manual lookup</h2>
            <form className="stack-form" onSubmit={search}>
              <div className="field">
                <label htmlFor="checkin-query">Ticket reference, username, email or registration ID</label>
                <input id="checkin-query" value={query} onChange={(e) => setQuery(e.target.value)} required />
              </div>
              <button className="button button-secondary" type="submit">Search tickets</button>
            </form>
            {lookup.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Reference</th><th>Attendee</th><th>Status</th><th></th></tr></thead>
                  <tbody>
                    {lookup.map((ticket) => (
                      <tr key={ticket.id}>
                        <td>{ticket.reference}</td>
                        <td>{ticket.username} · {ticket.university}</td>
                        <td>{ticket.status}</td>
                        <td>
                          {ticket.status === "ACTIVE" && (
                            <button className="button button-small" type="button" disabled={busy} onClick={() => void manualCheckIn(ticket)}>Check in</button>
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
