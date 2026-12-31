import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import awardIcon from "@iconify-icons/lucide/award";
import { api } from "../../api/client";
import type { AdminCertificatesResponse } from "../../api/types";
import ParticipantAvatar from "../../components/ParticipantAvatar";

export default function AdminCertificatesPage() {
  const [filter, setFilter] = useState("pending");
  const [audience, setAudience] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<AdminCertificatesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = () => {
    setLoading(true);
    api.getAdminCertificates({ filter, audience, q, page_size: 50 })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load certificates"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [filter, audience]);

  const issueSelected = async () => {
    if (!selected.length) return;
    try {
      const result = await api.issueAdminCertificates(selected);
      setMessage({ kind: "success", text: `Issued ${result.issued_count} certificate(s).` });
      setSelected([]);
      load();
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Issuance failed" });
    }
  };

  const preview = async (registrationId: number, certificateType?: string) => {
    try {
      const blob = await api.previewAdminCertificate({ registration_id: registrationId, certificate_type: certificateType });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Preview failed" });
    }
  };

  const revoke = async (certificateId: number) => {
    const reason = window.prompt("Reason for revoking this certificate:");
    if (!reason) return;
    try {
      await api.revokeAdminCertificate(certificateId, reason);
      setMessage({ kind: "success", text: "Certificate revoked." });
      load();
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Revocation failed" });
    }
  };

  return (
    <div className="admin-page">
      <div className="section-head" data-tour="admin-certificates">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>
            <Icon icon={awardIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Certificates
          </h1>
        </div>
      </div>

      <div className="admin-toolbar">
        <div className="filters">
          <select className="admin-select" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All eligible recipients</option>
            <option value="pending">Pending issuance</option>
            <option value="issued">Issued</option>
            <option value="winners">Winners</option>
            <option value="revoked">Revoked</option>
            <option value="competitors">Competitors</option>
            <option value="guests">Guests</option>
          </select>
          <select className="admin-select" value={audience} onChange={(e) => setAudience(e.target.value)}>
            <option value="">All audiences</option>
            <option value="COMPETITOR">Competitors</option>
            <option value="GUEST">Guests</option>
          </select>
          <input className="admin-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search recipient…" />
          <button className="admin-button" onClick={load}>Search</button>
        </div>
        <button className="admin-button primary" onClick={issueSelected} disabled={!selected.length}>Issue selected</button>
      </div>

      {data?.summary && (
        <div className="admin-grid cols-4">
          <div className="admin-card admin-stat"><span className="label">Eligible recipients</span><span className="value">{data.summary.eligible_recipients}</span></div>
          <div className="admin-card admin-stat"><span className="label">Issued</span><span className="value">{data.summary.issued}</span></div>
          <div className="admin-card admin-stat"><span className="label">Pending issuance</span><span className="value">{data.summary.pending_issuance}</span></div>
          <div className="admin-card admin-stat"><span className="label">Revoked</span><span className="value">{data.summary.revoked}</span></div>
        </div>
      )}

      {loading && <div className="admin-loading" role="status">Loading certificates…</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {message && (
        <div className={`alert ${message.kind === "error" ? "alert-error" : "alert-success"}`} role={message.kind === "error" ? "alert" : "status"}>
          {message.text}
        </div>
      )}
      {data && (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th></th><th>Recipient</th><th>University</th><th>Type</th><th>Eligibility</th><th>Issued</th><th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.results.map((row) => (
                <tr key={row.registration_id}>
                  <td>
                    {row.has_pending && (
                      <input type="checkbox" checked={selected.includes(row.registration_id)} onChange={(e) => {
                        setSelected((prev) => e.target.checked ? [...prev, row.registration_id] : prev.filter((id) => id !== row.registration_id));
                      }} />
                    )}
                  </td>
                  <td>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <ParticipantAvatar
                        name={row.full_name || row.username}
                        src={row.avatar_url}
                        variant={row.avatar_variant}
                        size="sm"
                      />
                      <div>
                        <strong>{row.full_name}</strong><br />
                        <span style={{ color: "rgb(var(--ink-500))" }}>@{row.username}</span>
                      </div>
                    </div>
                  </td>
                  <td>{row.university?.short_name || "—"}</td>
                  <td>{row.account_type}</td>
                  <td>
                    <span className={`admin-pill ${row.eligible ? "success" : "warning"}`}>
                      {row.eligible ? "Eligible" : "Not eligible"}
                    </span>
                    {!row.eligible && <div style={{ fontSize: 11, color: "rgb(var(--ink-500))" }}>{row.reason}</div>}
                  </td>
                  <td>
                    {row.certificates.map((cert: any) => (
                      <div key={cert.id}>
                        {cert.reference} · {cert.status}
                        {cert.status === "ISSUED" && (
                          <button className="admin-button" style={{ marginLeft: 6 }} onClick={() => revoke(cert.id)}>Revoke</button>
                        )}
                      </div>
                    ))}
                    {row.has_pending && (
                      <button className="admin-button" onClick={() => preview(row.registration_id, row.pending_certificates?.[0]?.certificate_type)}>
                        Preview
                      </button>
                    )}
                  </td>
                  <td>
                    {row.pending_certificates.map((spec: any) => (
                      <div key={spec.certificate_type} style={{ fontSize: 11 }}>{spec.certificate_type}</div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
