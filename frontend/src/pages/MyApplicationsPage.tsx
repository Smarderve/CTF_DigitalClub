import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import clipboardListIcon from "@iconify-icons/lucide/clipboard-list";
import { api } from "../api/client";
import type { ParticipantRegistration } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import {
  audienceLabels,
  errorMessage,
  formatDateTime,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../format";

export default function MyApplicationsPage() {
  const { session } = useAuth();
  const [items, setItems] = useState<ParticipantRegistration[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<number, string>>({});
  const [cancellingId, setCancellingId] = useState<number | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getMyRegistrations();
      setItems(data.results);
    } catch (err) {
      setError(errorMessage(err, "Your applications could not be loaded."));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function handleCancel(id: number) {
    setCancellingId(id);
    setActionError(null);
    setNotice(null);
    try {
      await api.cancelRegistration(id, reasons[id] ?? "");
      setNotice("Application cancelled.");
      await load();
    } catch (err) {
      setActionError(errorMessage(err, "The application could not be cancelled."));
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <AppShell>
        <header className="ctf-page-head">
          <h1>
            <Icon icon={clipboardListIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
            My applications
          </h1>
        </header>

        {notice && (
          <div className="alert alert-success" role="status">
            {notice}
          </div>
        )}
        {actionError && (
          <div className="alert alert-error" role="alert">
            {actionError}
          </div>
        )}
        {loading && (
          <div className="section-block" role="status">
            <p className="muted">Loading applications…</p>
          </div>
        )}
        {!loading && error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}
        {!loading && !error && items.length === 0 && (
          <div className="section-block">
            <h2>No applications yet</h2>
            <p className="muted">Register for the competition from the KIUT Digital Club Events page.</p>
          </div>
        )}
        {!loading && !error && items.length > 0 && (
          <div className="list-stack">
            {items.map((item) => (
              <article key={item.id} className="panel">
                <div className="panel-head">
                  <div>
                    <h2>
                      <Link to={`/events/${item.event.slug}/workspace`}>{item.event.name}</Link>
                    </h2>
                    <p className="muted">
                      Application #{item.id} · {audienceLabels[item.audience]} · {item.university.short_name}
                      {item.registration_number ? ` · ${item.registration_number}` : ""}
                    </p>
                  </div>
                  <span className={statusClass(item.status)}>
                    {registrationStatusLabels[item.status] ?? item.status}
                  </span>
                </div>
                <dl className="details details-compact">
                  <div>
                    <dt>Submitted</dt>
                    <dd>{formatDateTime(item.submitted_at)}</dd>
                  </div>
                  <div>
                    <dt>Review deadline</dt>
                    <dd>
                      {formatDateTime(item.review_deadline_at)}
                      {item.extension_granted_at ? " (extended by 48 hours)" : ""}
                    </dd>
                  </div>
                  <div>
                    <dt>Verification</dt>
                    <dd>{verificationStatusLabels[item.verification_status] ?? item.verification_status}</dd>
                  </div>
                  {item.decided_at && (
                    <div>
                      <dt>Decision recorded</dt>
                      <dd>{formatDateTime(item.decided_at)}</dd>
                    </div>
                  )}
                  {item.status === "REJECTED" && item.decision_reason && (
                    <div>
                      <dt>Decision reason</dt>
                      <dd>{item.decision_reason}</dd>
                    </div>
                  )}
                  {item.cancelled_at && (
                    <div>
                      <dt>Cancelled</dt>
                      <dd>{formatDateTime(item.cancelled_at)}</dd>
                    </div>
                  )}
                </dl>
                {item.information_request && (
                  <div className="alert">
                    <strong>More information requested:</strong> {item.information_request.message}
                  </div>
                )}
                {item.can_cancel && (
                  <div className="cancel-row">
                    <div className="field">
                      <label htmlFor={`reason-${item.id}`}>Cancellation reason (optional)</label>
                      <input
                        id={`reason-${item.id}`}
                        value={reasons[item.id] ?? ""}
                        maxLength={500}
                        onChange={(e) => setReasons((current) => ({ ...current, [item.id]: e.target.value }))}
                      />
                    </div>
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      disabled={cancellingId === item.id}
                      onClick={() => void handleCancel(item.id)}
                    >
                      {cancellingId === item.id ? "Cancelling…" : "Cancel application"}
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
    </AppShell>
  );
}
