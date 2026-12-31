import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import calendarIcon from "@iconify-icons/lucide/calendar";
import { api, ApiError } from "../../api/client";
import type { AdminEvent } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { AccessDenied } from "../../components/Layout";
import { errorMessage, eventStateLabels, formatDateTime, registrationDeadlineLabel, statusClass } from "../../format";

const editableStates = ["DRAFT", "PUBLISHED", "REGISTRATION_OPEN", "REGISTRATION_CLOSED"];

export default function AdminEventsPage() {
  const { session } = useAuth();
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const canConfigure = Boolean(session?.permissions.includes("event.configure"));

  useEffect(() => {
    let cancelled = false;
    api
      .getAdminEvents()
      .then((data) => {
        if (!cancelled) setEvents(data.results);
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 401)) setDenied(true);
        else setError(errorMessage(err, "Events could not be loaded."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <>
      <div className="admin-page">
        {denied ? (
          <div data-tour="admin-events">
            <AccessDenied message="Event management needs an active administrator role with MFA." />
          </div>
        ) : (
          <>
            <div className="section-head" data-tour="admin-events">
              <div>
                <p className="eyebrow">Administration</p>
                <h1>
                  <Icon icon={calendarIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
                  Events
                </h1>
              </div>
              {canConfigure && (
                <Link className="button" to="/admin/events/new">
                  Create event
                </Link>
              )}
            </div>
            {loading && (
              <div className="section-block" role="status">
                <p className="muted">Loading events…</p>
              </div>
            )}
            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}
            {!loading && !error && events.length === 0 && (
              <div className="section-block">
                <h2>No events yet</h2>
                <p className="muted">Create a draft event to configure dates, rules and quotas.</p>
              </div>
            )}
            {!loading && !error && events.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>State</th>
                      <th>Registration window</th>
                      <th>Event dates</th>
                      <th>Applicants</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id}>
                        <td>
                          <Link to={`/admin/events/${event.id}`}>{event.name}</Link>
                          <div className="cell-sub">{event.slug}</div>
                        </td>
                        <td>
                          <span className={statusClass(event.state)}>{eventStateLabels[event.state] ?? event.state}</span>
                        </td>
                        <td>
                          {formatDateTime(event.registration_opens_at, event.timezone)}
                          <div className="cell-sub">{registrationDeadlineLabel(event.registration_closes_at, event.timezone)}</div>
                        </td>
                        <td>
                          {formatDateTime(event.starts_at)}
                          <div className="cell-sub">to {formatDateTime(event.ends_at)}</div>
                        </td>
                        <td>
                          {event.competitor_reserved}/{event.competitor_capacity ?? "∞"} competitors
                          <div className="cell-sub">
                            {event.guest_reserved}/{event.guest_capacity ?? "∞"} guests
                          </div>
                        </td>
                        <td>
                          <div className="row-actions">
                            <Link className="button button-secondary button-small" to={`/admin/events/${event.id}`}>
                              Open
                            </Link>
                            {canConfigure && editableStates.includes(event.state) && (
                              <Link className="button button-quiet button-small" to={`/admin/events/${event.id}/edit`}>
                                Edit
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
