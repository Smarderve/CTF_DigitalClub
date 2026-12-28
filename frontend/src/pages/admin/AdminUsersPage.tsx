import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import type { AdminUserSummary, AdminUsersResponse } from "../../api/types";

export default function AdminUsersPage() {
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState<AdminUsersResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState(params.get("q") || "");
  const category = params.get("category") || "";
  const status = params.get("status") || "";
  const page = Number(params.get("page") || "1");

  const query = useMemo(() => ({ q, category, status, page, page_size: 20 }), [q, category, status, page]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.getAdminUsers(query)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load users");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next);
  };

  return (
    <div className="admin-page">
      <div className="admin-toolbar">
        <div className="filters">
          <input className="admin-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, username, email…" />
          <button className="admin-button" onClick={() => updateParam("q", q)}>Search</button>
          <select className="admin-select" value={category} onChange={(e) => updateParam("category", e.target.value)}>
            <option value="">All categories</option>
            <option value="COMPETITOR">Competitors</option>
            <option value="GUEST">Guests</option>
            <option value="ADMINISTRATOR">Administrators</option>
            <option value="OTHER">Other / pending</option>
          </select>
          <select className="admin-select" value={status} onChange={(e) => updateParam("status", e.target.value)}>
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
            <option value="DEACTIVATED">Deactivated</option>
            <option value="PENDING_VERIFICATION">Pending verification</option>
          </select>
        </div>
        {data && <div className="admin-loading" style={{ padding: 0 }}>Total: {data.count}</div>}
      </div>

      {loading && <div className="admin-loading">Loading users…</div>}
      {error && <div className="admin-empty">{error}</div>}
      {data && (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>User</th><th>Email</th><th>University</th><th>Category</th><th>Status</th><th>Created</th><th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((user: AdminUserSummary) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.full_name}</strong><br />
                      <span style={{ color: "rgb(var(--ink-500))" }}>@{user.username}</span>
                    </td>
                    <td>{user.email}</td>
                    <td>{user.university?.short_name || "—"}</td>
                    <td>{user.effective_category}</td>
                    <td>
                      <span className={`admin-pill ${user.is_active ? "success" : "danger"}`}>{user.account_status}</span>
                    </td>
                    <td>{new Date(user.created_at).toLocaleDateString()}</td>
                    <td><Link to={`/admin/users/${user.id}`} className="admin-button">View</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="admin-toolbar">
            <button className="admin-button" disabled={page <= 1} onClick={() => updateParam("page", String(page - 1))}>Previous</button>
            <span>Page {data.page} of {data.pages}</span>
            <button className="admin-button" disabled={page >= data.pages} onClick={() => updateParam("page", String(page + 1))}>Next</button>
          </div>
        </>
      )}
    </div>
  );
}
