import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import cogIcon from "@iconify-icons/lucide/cog";
import { api } from "../../api/client";

export default function AdminSettingsPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.getAdminSettings()
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load settings");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <div className="admin-loading" role="status" data-tour="admin-settings">Loading competition settings…</div>;
  if (error || !data?.event) {
    return <div className="alert alert-error" role="alert" data-tour="admin-settings">{error || "No settings available."}</div>;
  }

  const event = data.event;
  return (
    <div className="admin-page">
      <div className="section-head" data-tour="admin-settings">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>
            <Icon icon={cogIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Competition settings
          </h1>
        </div>
      </div>
      <div className="admin-card">
        <h2>Competition identity</h2>
        <div className="admin-grid cols-2">
          <div><strong>Name</strong><br />{event.name}</div>
          <div><strong>Slug</strong><br />{event.slug}</div>
          <div><strong>State</strong><br />{event.state_label}</div>
          <div><strong>Timezone</strong><br />{event.timezone}</div>
        </div>
      </div>
      <div className="admin-card">
        <h2>Registration</h2>
        <div className="admin-grid cols-2">
          <div><strong>Opens</strong><br />{event.registration_opens_at ? new Date(event.registration_opens_at).toLocaleString() : "—"}</div>
          <div><strong>Closes</strong><br />{event.registration_closes_at ? new Date(event.registration_closes_at).toLocaleString() : "—"}</div>
          <div><strong>Window open</strong><br />{event.registration_window_open ? "Yes" : event.registration_reason || "No"}</div>
          <div><strong>Competitor capacity</strong><br />{event.competitor_capacity ?? "Unlimited"}</div>
          <div><strong>Guest capacity</strong><br />{event.guest_capacity ?? "Unlimited"}</div>
        </div>
      </div>
      <div className="admin-card">
        <h2>Challenges</h2>
        <div className="admin-grid cols-2">
          <div><strong>Total</strong><br />{event.challenge_counts.total}</div>
          <div><strong>Published</strong><br />{event.challenge_counts.published}</div>
          <div><strong>Draft</strong><br />{event.challenge_counts.draft}</div>
          <div><strong>Archived</strong><br />{event.challenge_counts.archived}</div>
          <div><strong>Availability</strong><br />{event.challenge_availability}</div>
        </div>
      </div>
      <div className="admin-card">
        <h2>Scoring and attendance</h2>
        <div className="admin-grid cols-2">
          <div><strong>Scoreboard freeze</strong><br />{event.scoreboard_freeze_enabled ? "Enabled" : "Disabled"}</div>
          <div><strong>First Blood bonus</strong><br />{event.first_blood_bonus_points}</div>
          <div><strong>Leaderboard public</strong><br />{event.leaderboard_public ? "Yes" : "No"}</div>
          <div><strong>Results published</strong><br />{event.results_published_at ? new Date(event.results_published_at).toLocaleString() : "No"}</div>
        </div>
      </div>
    </div>
  );
}
