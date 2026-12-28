import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import type { AdminDashboard } from "../../api/types";

export default function AdminDashboardPage() {
  const [data, setData] = useState<AdminDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.getAdminDashboard()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load dashboard");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <div className="admin-loading">Loading competition operations…</div>;
  if (error || !data) return <div className="admin-empty">{error || "No dashboard data available."}</div>;

  const stat = (label: string, value: number | string, hint?: string) => (
    <div className="admin-card admin-stat">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {hint && <span className="label">{hint}</span>}
    </div>
  );

  return (
    <div className="admin-page">
      <div className="admin-grid cols-4">
        {stat("Registered users", data.users.total, `${data.users.competitors} competitors · ${data.users.guests} guests`)}
        {stat("Applications", data.applications.total, `${data.applications.pending} pending · ${data.applications.approved} approved`)}
        {stat("Challenges", data.challenges.total, `${data.challenges.published} published · ${data.challenges.draft} draft`)}
        {stat("Tickets", data.tickets.issued, `${data.tickets.verified} verified · ${data.tickets.not_checked_in} remaining`)}
        {stat("Certificates", data.certificates.issued, `${data.certificates.pending_issuance} pending`)}
        {stat("Successful solves", data.activity.successful_submissions, `${data.activity.incorrect_submissions} incorrect`)}
        {stat("Active competitors", data.activity.active_competitors, `${data.activity.total_solvers} total solvers`)}
        {stat("Check-ins today", data.operational.checkins_today, `${data.tickets.verified} total verified`)}
      </div>

      {data.event && (
        <div className="admin-card">
          <h2>Competition status</h2>
          <div className="admin-grid cols-3">
            <div><strong>{data.event.name}</strong><br />{data.event.state_label}</div>
            <div>Registration: {data.event.registration_window_open ? "Open" : data.event.registration_reason || "Closed"}</div>
            <div>Leaderboard: {data.event.leaderboard_public ? "Public" : "Frozen"}</div>
            <div>Published challenges: {data.event.published_challenges}</div>
            <div>Challenge availability: {data.event.challenges_available ? "Available now" : "Locked"}</div>
            <div>Results published: {data.event.results_published_at ? "Yes" : "No"}</div>
          </div>
        </div>
      )}

      {data.attention.length > 0 && (
        <div className="admin-card">
          <h2>Requires attention</h2>
          <div className="admin-grid cols-2">
            {data.attention.map((item) => (
              <Link key={item.key} to={item.url} className="admin-card" style={{ textDecoration: "none" }}>
                <strong>{item.label}</strong>
                <div className="admin-stat"><span className="value">{item.count}</span></div>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="admin-card">
        <h2>Recent activity</h2>
        {data.recent_activity.length === 0 ? (
          <div className="admin-empty">No recent activity recorded.</div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Time</th><th>Activity</th><th>Details</th></tr></thead>
              <tbody>
                {data.recent_activity.map((item, index) => (
                  <tr key={`${item.type}-${index}`}>
                    <td>{new Date(item.timestamp).toLocaleString()}</td>
                    <td>{item.title}</td>
                    <td>{item.subtitle}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
