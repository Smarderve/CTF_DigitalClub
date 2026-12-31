import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import houseIcon from "@iconify-icons/lucide/house";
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

  if (loading) return <div className="admin-loading" role="status">Loading competition operations…</div>;
  if (error || !data) {
    return (
      <div className="alert alert-error" role="alert">
        {error || "No dashboard data available."}
      </div>
    );
  }

  const stat = (label: string, value: number | string, hint?: string) => (
    <div className="admin-stat">
      <span className="label">{label}</span>
      <span className="value">{value}</span>
      {hint && <span className="label">{hint}</span>}
    </div>
  );

  return (
    <div className="admin-page">
      <div className="section-head" data-tour="admin-dashboard">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>
            <Icon icon={houseIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Dashboard
          </h1>
        </div>
      </div>

      {data.event && (
        <section className="admin-card" aria-labelledby="competition-status-heading" data-tour="admin-dashboard-status">
          <h2 id="competition-status-heading">Competition status</h2>
          <div className="admin-grid cols-3">
            <div><strong>{data.event.name}</strong><br />{data.event.state_label}</div>
            <div>Registration: {data.event.registration_window_open ? "Open" : data.event.registration_reason || "Closed"}</div>
            <div>Leaderboard: {data.event.leaderboard_public ? "Public" : "Frozen"}</div>
            <div>Published challenges: {data.event.published_challenges}</div>
            <div>Challenge availability: {data.event.challenges_available ? "Available now" : "Locked"}</div>
            <div>Results published: {data.event.results_published_at ? "Yes" : "No"}</div>
          </div>
        </section>
      )}

      <section className="admin-card" aria-labelledby="key-numbers-heading" data-tour="admin-dashboard-metrics">
        <h2 id="key-numbers-heading">Key numbers</h2>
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
      </section>

      <section className="admin-card" aria-labelledby="category-statistics-heading">
        <h2 id="category-statistics-heading">Challenges by category</h2>
        <div className="admin-grid cols-4">
          {(data.challenges.by_category ?? []).map((item) => (
            <Link
              key={item.slug}
              to={`/admin/challenges?category=${item.slug}`}
              className="admin-card"
              style={{ textDecoration: "none" }}
            >
              <strong>{item.name}</strong>
              <div className="admin-stat">
                <span className="value">{item.count}</span>
                <span className="label">{item.published} published</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {data.attention.length > 0 && (
        <section className="admin-card" aria-labelledby="attention-heading">
          <h2 id="attention-heading">Requires attention</h2>
          <div className="admin-grid cols-2">
            {data.attention.map((item) => (
              <Link key={item.key} to={item.url} className="admin-card" style={{ textDecoration: "none" }}>
                <strong>{item.label}</strong>
                <div className="admin-stat"><span className="value">{item.count}</span></div>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="admin-card" aria-labelledby="recent-activity-heading">
        <h2 id="recent-activity-heading">Recent activity</h2>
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
      </section>
    </div>
  );
}
