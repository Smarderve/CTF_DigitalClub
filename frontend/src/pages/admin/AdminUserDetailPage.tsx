import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import userRoundIcon from "@iconify-icons/lucide/user-round";
import { api } from "../../api/client";
import ParticipantAvatar from "../../components/ParticipantAvatar";

export default function AdminUserDetailPage() {
  const { id } = useParams();
  const userId = Number(id);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusReason, setStatusReason] = useState("");
  const [actionMessage, setActionMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const load = () => {
    setLoading(true);
    api.getAdminUser(userId)
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load user"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!Number.isFinite(userId)) return;
    load();
  }, [userId]);

  if (loading) return <div className="admin-loading" role="status">Loading user…</div>;
  if (error || !data) return <div className="alert alert-error" role="alert">{error || "User not found."}</div>;

  const user = data.user;
  const run = async (fn: () => Promise<any>, success: string) => {
    try {
      await fn();
      setActionMessage({ kind: "success", text: success });
      load();
    } catch (err) {
      setActionMessage({ kind: "error", text: err instanceof Error ? err.message : "Action failed" });
    }
  };

  return (
    <div className="admin-page">
      <div className="section-head">
        <div>
          <p className="eyebrow">Participants</p>
          <h1>
            <Icon icon={userRoundIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Participant detail
          </h1>
        </div>
      </div>
      <div className="admin-card">
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
          <ParticipantAvatar
            name={user.full_name || user.username}
            src={user.avatar_url}
            variant={user.avatar_variant}
            size="md"
          />
          <h2>{user.full_name}</h2>
        </div>
        <div className="admin-grid cols-3">
          <div><strong>Username</strong><br />@{user.username}</div>
          <div><strong>Email</strong><br />{user.email}</div>
          <div><strong>Phone</strong><br />{user.phone_number || "—"}</div>
          <div><strong>University</strong><br />{user.university?.name || "—"}</div>
          <div><strong>Category</strong><br />{user.effective_category}</div>
          <div><strong>Status</strong><br />{user.account_status}</div>
          <div><strong>Created</strong><br />{new Date(user.created_at).toLocaleString()}</div>
          <div><strong>Roles</strong><br />{user.roles?.join(", ") || "None"}</div>
        </div>
      </div>

      <div className="admin-card">
        <h2>Account actions</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
          <button className="admin-button" onClick={() => run(() => api.setAdminUserStatus(userId, "ACTIVE", statusReason), "Account activated.")}>Activate</button>
          <button className="admin-button" onClick={() => run(() => api.setAdminUserStatus(userId, "SUSPENDED", statusReason), "Account suspended.")}>Suspend</button>
          <button className="admin-button danger" onClick={() => run(() => api.setAdminUserStatus(userId, "DEACTIVATED", statusReason), "Account deactivated.")}>Deactivate</button>
          <button className="admin-button" onClick={() => run(() => api.resetAdminUserPassword(userId).then((r) => setActionMessage({ kind: "success", text: `Temporary password: ${r.temporary_password}` })), "Password reset.")}>Reset password</button>
          <button className="admin-button" onClick={() => run(() => api.revokeAdminUserSessions(userId), "Sessions revoked.")}>Revoke sessions</button>
        </div>
        <textarea className="admin-input" style={{ width: "100%", minHeight: 70 }} value={statusReason} onChange={(e) => setStatusReason(e.target.value)} placeholder="Reason for status change" />
        {actionMessage && (
          <div className={`alert ${actionMessage.kind === "error" ? "alert-error" : "alert-success"}`} role={actionMessage.kind === "error" ? "alert" : "status"}>
            {actionMessage.text}
          </div>
        )}
      </div>

      <div className="admin-card">
        <h2>Registrations</h2>
        {data.registrations?.length ? (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>ID</th><th>Event</th><th>Audience</th><th>Status</th><th>Submitted</th></tr></thead>
              <tbody>
                {data.registrations.map((reg: any) => (
                  <tr key={reg.id}>
                    <td>{reg.id}</td>
                    <td>{reg.event?.name || reg.event_id}</td>
                    <td>{reg.audience}</td>
                    <td>{reg.status}</td>
                    <td>{new Date(reg.submitted_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="admin-empty">No registrations.</div>}
      </div>

      {data.competition && (
        <div className="admin-card">
          <h2>Competition information</h2>
          <div className="admin-grid cols-3">
            <div><strong>Competition points</strong><br />{data.competition.competition_points}</div>
            <div><strong>Competition rank</strong><br />{data.competition.competition_rank ?? "—"}</div>
            <div><strong>Solves</strong><br />{data.competition.solves}</div>
            <div><strong>First Bloods</strong><br />{data.competition.first_bloods}</div>
            <div><strong>Flags submitted</strong><br />{data.competition.flags_submitted}</div>
            <div><strong>Correct submissions</strong><br />{data.competition.correct_submissions}</div>
            <div><strong>Progression XP</strong><br />{data.competition.progression?.xp ?? 0}</div>
            <div><strong>Progression level</strong><br />{data.competition.progression?.level ?? 0}</div>
            <div><strong>Progression tier</strong><br />{data.competition.progression?.tier ?? "—"}</div>
          </div>
        </div>
      )}

      <div className="admin-card">
        <h2>Certificates</h2>
        {data.certificates?.issued?.length ? (
          <ul>
            {data.certificates.issued.map((cert: any) => (
              <li key={cert.id}>{cert.title} · {cert.reference} · {cert.status}</li>
            ))}
          </ul>
        ) : <div className="admin-empty">No certificates issued.</div>}
      </div>
    </div>
  );
}
