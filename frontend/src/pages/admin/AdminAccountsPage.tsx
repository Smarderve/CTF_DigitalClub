import { useEffect, useState } from "react";
import { api } from "../../api/client";

export default function AdminAccountsPage() {
  const [admins, setAdmins] = useState<any[]>([]);
  const [roles, setRoles] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [grantUserId, setGrantUserId] = useState("");
  const [grantRole, setGrantRole] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    Promise.all([api.getAdminUsers({ category: "ADMINISTRATOR", page_size: 100 }), api.getAdminRoles()])
      .then(([users, roleData]) => {
        setAdmins(users.results);
        setRoles(roleData);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Could not load administrators"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const grant = async () => {
    try {
      await api.grantAdminAccess({ user_id: Number(grantUserId), role: grantRole, reason: "Granted from admin accounts page" });
      setMessage("Role granted.");
      setGrantUserId("");
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Grant failed");
    }
  };

  const revoke = async (userId: number, role: string) => {
    try {
      await api.revokeAdminAccess({ user_id: userId, role, reason: "Revoked from admin accounts page" });
      setMessage("Role revoked.");
      load();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Revoke failed");
    }
  };

  if (loading) return <div className="admin-loading">Loading administrator accounts…</div>;
  if (error) return <div className="admin-empty">{error}</div>;

  return (
    <div className="admin-page">
      <div className="admin-card">
        <h2>Grant administrator role</h2>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input className="admin-input" value={grantUserId} onChange={(e) => setGrantUserId(e.target.value)} placeholder="User ID" />
          <select className="admin-select" value={grantRole} onChange={(e) => setGrantRole(e.target.value)}>
            <option value="">Select role</option>
            {roles && Object.keys(roles.role_bundles || {}).map((role) => <option key={role} value={role}>{role}</option>)}
          </select>
          <button className="admin-button primary" onClick={grant}>Grant</button>
        </div>
        {message && <div className="admin-loading" style={{ padding: "8px 0" }}>{message}</div>}
      </div>

      <div className="admin-card">
        <h2>Administrator accounts</h2>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>User</th><th>Roles</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {admins.map((user) => (
                <tr key={user.id}>
                  <td><strong>{user.full_name}</strong><br />@{user.username}</td>
                  <td>{user.roles.join(", ") || "None"}</td>
                  <td>{user.account_status}</td>
                  <td>
                    {user.roles.map((role: string) => (
                      <button key={role} className="admin-button" style={{ marginRight: 6 }} onClick={() => void revoke(user.id, role)}>
                        Revoke {role}
                      </button>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
