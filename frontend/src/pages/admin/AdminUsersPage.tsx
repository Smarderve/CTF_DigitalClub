import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import usersIcon from "@iconify-icons/lucide/users";
import { api } from "../../api/client";
import type { AdminUserSummary, AdminUsersResponse } from "../../api/types";
import ParticipantAvatar from "../../components/ParticipantAvatar";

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
  const heading = category === "COMPETITOR" ? "Competitors" : category === "GUEST" ? "Guests" : "All users";

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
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

  function submitSearch(event: FormEvent) {
    event.preventDefault();
    updateParam("q", q);
  }

  return (
    <div className="admin-page">
      <div className="section-head" data-tour="admin-participants">
        <div>
          <p className="eyebrow">Participants</p>
          <h1>
            <Icon icon={usersIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            {heading}
          </h1>
        </div>
        {data && (
          <span className="muted">
            {data.count} {data.count === 1 ? "user" : "users"}
          </span>
        )}
      </div>

      <form className="filter-bar" onSubmit={submitSearch}>
        <div className="field">
          <label htmlFor="user_search">Search participants</label>
          <input
            id="user_search"
            value={q}
            onChange={(event) => setQ(event.target.value)}
            placeholder="Name, username or email…"
          />
        </div>
        <div className="field">
          <label htmlFor="user_category">Category</label>
          <select
            id="user_category"
            value={category}
            onChange={(event) => updateParam("category", event.target.value)}
          >
            <option value="">All categories</option>
            <option value="COMPETITOR">Competitors</option>
            <option value="GUEST">Guests</option>
            <option value="ADMINISTRATOR">Administrators</option>
            <option value="OTHER">Other / pending</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="user_status">Status</label>
          <select
            id="user_status"
            value={status}
            onChange={(event) => updateParam("status", event.target.value)}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="SUSPENDED">Suspended</option>
            <option value="DEACTIVATED">Deactivated</option>
            <option value="PENDING_VERIFICATION">Pending verification</option>
          </select>
        </div>
        <div className="filter-actions">
          <button className="button" type="submit">Search</button>
          <button
            className="button button-secondary"
            type="button"
            onClick={() => {
              setQ("");
              setParams({});
            }}
          >
            Clear
          </button>
        </div>
      </form>

      {loading && <div className="admin-loading" role="status">Loading users…</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {!loading && !error && data && data.results.length === 0 && (
        <div className="admin-empty">
          <strong>No users match these filters</strong>
          <p className="muted">Change the search text or clear a filter.</p>
        </div>
      )}
      {!loading && !error && data && data.results.length > 0 && (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Email</th>
                  <th>University</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.results.map((user: AdminUserSummary) => (
                  <tr key={user.id}>
                    <td>
                      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <ParticipantAvatar
                          name={user.full_name || user.username}
                          src={user.avatar_url}
                          variant={user.avatar_variant}
                          size="sm"
                        />
                        <div>
                          <strong>{user.full_name}</strong>
                          <div className="cell-sub">@{user.username}</div>
                        </div>
                      </div>
                    </td>
                    <td>{user.email}</td>
                    <td>{user.university?.short_name || "—"}</td>
                    <td>{user.effective_category}</td>
                    <td>
                      <span className={`admin-pill ${user.is_active ? "success" : "danger"}`}>
                        {user.account_status}
                      </span>
                    </td>
                    <td>{new Date(user.created_at).toLocaleDateString()}</td>
                    <td>
                      <Link to={`/admin/users/${user.id}`} className="button button-secondary button-small">
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="toolbar">
            <span className="muted">
              Page {data.page} of {Math.max(1, data.pages)}
            </span>
            <div className="row-actions">
              <button
                className="button button-secondary button-small"
                type="button"
                disabled={page <= 1}
                onClick={() => updateParam("page", String(page - 1))}
              >
                Previous
              </button>
              <button
                className="button button-secondary button-small"
                type="button"
                disabled={page >= data.pages}
                onClick={() => updateParam("page", String(page + 1))}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
