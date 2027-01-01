import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import shieldIcon from "@iconify-icons/lucide/shield";
import { api } from "../../api/client";

export default function AdminAccountsPage() {
  const [admins, setAdmins] = useState<any[]>([]);
  const [roles, setRoles] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [grantUserId, setGrantUserId] = useState("");
  const [grantRole, setGrantRole] = useState("");
  const [newAdmin, setNewAdmin] = useState({ full_name: "", username: "", email: "", password: "", role: "" });
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);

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

  const createAdministrator = async () => {
    setCreating(true);
    try {
      await api.createAdministrator(newAdmin);
      setMessage({ kind: "success", text: "Administrator account created." });
      setNewAdmin({ full_name: "", username: "", email: "", password: "", role: "" });
      load();
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Could not create administrator" });
    } finally {
      setCreating(false);
    }
  };

  const grant = async () => {
    try {
      await api.grantAdminAccess({ user_id: Number(grantUserId), role: grantRole, reason: "Granted from admin accounts page" });
      setMessage({ kind: "success", text: "Role granted." });
      setGrantUserId("");
      load();
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Grant failed" });
    }
  };

  const revoke = async (userId: number, role: string) => {
    try {
      await api.revokeAdminAccess({ user_id: userId, role, reason: "Revoked from admin accounts page" });
      setMessage({ kind: "success", text: "Role revoked." });
      load();
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof Error ? err.message : "Revoke failed" });
    }
  };

  if (loading) return <div className="admin-loading" role="status" data-tour="admin-accounts">Loading administrator accounts…</div>;
  if (error) return <div className="alert alert-error" role="alert" data-tour="admin-accounts">{error}</div>;

  return (
    <div className="admin-page">
      <div className="section-head" data-tour="admin-accounts">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>
            <Icon icon={shieldIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Admin accounts &amp; permissions
          </h1>
        </div>
      </div>

      {message && (
        <div className={`alert ${message.kind === "error" ? "alert-error" : "alert-success"}`} role={message.kind === "error" ? "alert" : "status"}>
          {message.text}
        </div>
      )}

      <section className="admin-card">
        <h2>Create administrator account</h2>
        <form
          className="filter-bar"
          style={{ margin: 0 }}
          onSubmit={(event) => {
            event.preventDefault();
            void createAdministrator();
          }}
        >
          <div className="field"><label>Full name</label><input value={newAdmin.full_name} onChange={(e) => setNewAdmin({ ...newAdmin, full_name: e.target.value })} /></div>
          <div className="field"><label>Username</label><input value={newAdmin.username} onChange={(e) => setNewAdmin({ ...newAdmin, username: e.target.value })} /></div>
          <div className="field"><label>Email</label><input type="email" value={newAdmin.email} onChange={(e) => setNewAdmin({ ...newAdmin, email: e.target.value })} /></div>
          <div className="field"><label>Password</label><input type="password" value={newAdmin.password} onChange={(e) => setNewAdmin({ ...newAdmin, password: e.target.value })} /></div>
          <div className="field">
            <label>Role</label>
            <select value={newAdmin.role} onChange={(e) => setNewAdmin({ ...newAdmin, role: e.target.value })}>
              <option value="">Select role</option>
              {roles && Object.keys(roles.role_bundles || {}).filter((role) => role !== "Super Administrator").map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </select>
          </div>
          <div className="filter-actions">
            <button className="button" type="submit" disabled={creating || !newAdmin.full_name || !newAdmin.username || !newAdmin.email || !newAdmin.password || !newAdmin.role}>Create</button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2>Grant administrator role</h2>
        <form
          className="filter-bar"
          style={{ margin: 0 }}
          onSubmit={(event) => {
            event.preventDefault();
            void grant();
          }}
        >
          <div className="field">
            <label htmlFor="grant-user-id">User ID</label>
            <input
              id="grant-user-id"
              value={grantUserId}
              onChange={(e) => setGrantUserId(e.target.value)}
              placeholder="User ID"
            />
          </div>
          <div className="field">
            <label htmlFor="grant-role">Role</label>
            <select id="grant-role" value={grantRole} onChange={(e) => setGrantRole(e.target.value)}>
              <option value="">Select role</option>
              {roles && Object.keys(roles.role_bundles || {}).map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </select>
          </div>
          <div className="filter-actions">
            <button className="button" type="submit" disabled={!grantUserId || !grantRole}>Grant</button>
          </div>
        </form>
      </section>

      <section className="admin-card">
        <h2>Administrator accounts</h2>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead><tr><th>User</th><th>Roles</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {admins.map((user) => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.full_name}</strong>
                    <div className="cell-sub">@{user.username}</div>
                  </td>
                  <td>{user.roles.join(", ") || "None"}</td>
                  <td>
                    <span className={`admin-pill ${user.is_active ? "success" : "danger"}`}>{user.account_status}</span>
                  </td>
                  <td>
                    <div className="row-actions">
                      {user.roles.map((role: string) => (
                        <button key={role} className="admin-button" onClick={() => void revoke(user.id, role)}>
                          Revoke {role}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
