import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import clipboardCheckIcon from "@iconify-icons/lucide/clipboard-check";
import { api, ApiError } from "../../api/client";
import type { AdminEvent, AdminRegistrationListResponse, University } from "../../api/types";
import { useAuth } from "../../auth/AuthContext";
import { AccessDenied } from "../../components/Layout";
import ParticipantAvatar from "../../components/ParticipantAvatar";
import {
  audienceLabels,
  errorMessage,
  formatDateTime,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../../format";

const statusOptions = ["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW", "APPROVED", "REJECTED", "CANCELLED", "EXPIRED"];

export default function AdminRegistrationsPage() {
  const { session } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const canReview = Boolean(session?.permissions.includes("registration.review"));

  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [universities, setUniversities] = useState<University[]>([]);
  const [data, setData] = useState<AdminRegistrationListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const [eventFilter, setEventFilter] = useState(searchParams.get("event") ?? "");
  const [universityFilter, setUniversityFilter] = useState(searchParams.get("university") ?? "");
  const [audienceFilter, setAudienceFilter] = useState(searchParams.get("audience") ?? "");
  const [statusFilter, setStatusFilter] = useState(searchParams.get("status") ?? "");
  const page = Math.max(1, Number(searchParams.get("page") ?? "1") || 1);

  useEffect(() => {
    if (!canReview) return;
    Promise.all([api.getAdminEvents().catch(() => ({ results: [] })), api.getUniversities().catch(() => ({ results: [] }))])
      .then(([eventData, universityData]) => {
        setEvents(eventData.results);
        setUniversities(universityData.results);
      })
      .catch(() => {
        // Filters stay usable with event and university text values unset.
      });
  }, [canReview]);

  const load = useCallback(async () => {
    if (!canReview) {
      setDenied(true);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await api.getAdminRegistrations({
        event: eventFilter,
        university: universityFilter,
        audience: audienceFilter,
        status: statusFilter,
        page,
      });
      setData(result);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 403 || err.status === 401)) setDenied(true);
      else setError(errorMessage(err, "Applications could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, [audienceFilter, canReview, eventFilter, page, statusFilter, universityFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  function applyFilters(event: FormEvent) {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (eventFilter) next.event = eventFilter;
    if (universityFilter) next.university = universityFilter;
    if (audienceFilter) next.audience = audienceFilter;
    if (statusFilter) next.status = statusFilter;
    setSearchParams(next);
  }

  function changePage(nextPage: number) {
    const next: Record<string, string> = {};
    if (eventFilter) next.event = eventFilter;
    if (universityFilter) next.university = universityFilter;
    if (audienceFilter) next.audience = audienceFilter;
    if (statusFilter) next.status = statusFilter;
    if (nextPage > 1) next.page = String(nextPage);
    setSearchParams(next);
  }

  return (
    <>
      <div className="admin-page">
        {denied ? (
          <AccessDenied message="The registration queue needs the registration.review permission." />
        ) : (
          <>
            <div className="section-head">
              <div>
                <p className="eyebrow">Participants</p>
                <h1>
                  <Icon icon={clipboardCheckIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
                  {statusFilter === "SUBMITTED" ? "Applications" : "Registrations"}
                </h1>
              </div>
            </div>

            <form className="filter-bar" onSubmit={applyFilters}>
              <div className="field">
                <label htmlFor="filter_event">Event</label>
                <select id="filter_event" value={eventFilter} onChange={(e) => setEventFilter(e.target.value)}>
                  <option value="">All events</option>
                  {events.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="filter_university">University</label>
                <select id="filter_university" value={universityFilter} onChange={(e) => setUniversityFilter(e.target.value)}>
                  <option value="">All universities</option>
                  {universities.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.short_name} — {item.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="filter_audience">Participant category</label>
                <select id="filter_audience" value={audienceFilter} onChange={(e) => setAudienceFilter(e.target.value)}>
                  <option value="">All categories</option>
                  <option value="COMPETITOR">Competitor</option>
                  <option value="GUEST">Attendee</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="filter_status">Status</label>
                <select id="filter_status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">All statuses</option>
                  {statusOptions.map((status) => (
                    <option key={status} value={status}>
                      {registrationStatusLabels[status] ?? status}
                    </option>
                  ))}
                </select>
              </div>
              <div className="filter-actions">
                <button className="button" type="submit">
                  Apply filters
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    setEventFilter("");
                    setUniversityFilter("");
                    setAudienceFilter("");
                    setStatusFilter("");
                    setSearchParams({});
                  }}
                >
                  Clear
                </button>
              </div>
            </form>

            {loading && (
              <div className="section-block" role="status">
                <p className="muted">Loading applications…</p>
              </div>
            )}
            {error && (
              <div className="alert alert-error" role="alert">
                {error}
              </div>
            )}
            {!loading && !error && data && data.results.length === 0 && (
              <div className="section-block">
                <h2>No applications match these filters</h2>
                <p className="muted">Clear a filter or wait for competitors and guests to apply.</p>
              </div>
            )}
            {!loading && !error && data && data.results.length > 0 && (
              <>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Applicant</th>
                        <th>Event</th>
                        <th>University</th>
                        <th>Category</th>
                        <th>Status</th>
                        <th>Verification</th>
                        <th>Review deadline</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.results.map((item) => (
                        <tr key={item.id}>
                          <td>
                            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                              <ParticipantAvatar
                                name={item.applicant.full_name || item.applicant.username}
                                src={item.applicant.avatar_url}
                                variant={item.applicant.avatar_variant}
                                size="sm"
                              />
                              <div>
                                {item.applicant.full_name}
                                <div className="cell-sub">{item.applicant.email}</div>
                                {item.applicant.phone_number && (
                                  <div className="cell-sub">{item.applicant.phone_number}</div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>{item.event.name}</td>
                          <td>
                            {item.university.short_name}
                            {item.university.is_unlisted && <div className="cell-sub">Unlisted institution</div>}
                          </td>
                          <td>{audienceLabels[item.audience] ?? item.audience}</td>
                          <td>
                            <span className={statusClass(item.status)}>
                              {registrationStatusLabels[item.status] ?? item.status}
                            </span>
                          </td>
                          <td>{verificationStatusLabels[item.verification_status] ?? item.verification_status}</td>
                          <td>
                            {formatDateTime(item.review_deadline_at)}
                            {item.extension_count > 0 && <div className="cell-sub">Extended once</div>}
                          </td>
                          <td>
                            <Link className="button button-secondary button-small" to={`/admin/registrations/${item.id}`}>
                              Review
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="toolbar">
                  <span className="muted">
                    Page {data.page} of {Math.max(1, data.pages)} · {data.count} application{data.count === 1 ? "" : "s"}
                  </span>
                  <div className="row-actions">
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      disabled={page <= 1}
                      onClick={() => changePage(page - 1)}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="button button-secondary button-small"
                      disabled={page >= data.pages}
                      onClick={() => changePage(page + 1)}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </>
  );
}
