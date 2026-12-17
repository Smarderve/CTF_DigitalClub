import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { AdminOverview } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import { AccessDenied, PageShell, TopBar } from "../components/Layout";

export default function AdminPage() {
  const { session } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!session?.is_administrator) {
      setState("denied");
      return;
    }
    api
      .getAdminOverview()
      .then((data) => {
        if (cancelled) return;
        setOverview(data);
        setState("ready");
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 401)) {
          setState("denied");
        } else {
          setError(err instanceof ApiError ? err.message : "Overview could not be loaded.");
          setState("error");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [session]);

  return (
    <>
      <TopBar />
      <PageShell>
        {state === "loading" && (
          <div className="state-panel" role="status">
            <p className="eyebrow">Administrator access</p>
            <h1>Checking permissions…</h1>
          </div>
        )}
        {state === "denied" && (
          <AccessDenied message="The administrator overview needs an active administrator role and a session verified with MFA." />
        )}
        {state === "error" && (
          <div className="state-panel" role="alert">
            <p className="eyebrow error-text">Request failed</p>
            <h1>Overview could not be loaded</h1>
            <p>{error}</p>
            <Link className="button button-secondary" to="/">
              Back to your account
            </Link>
          </div>
        )}
        {state === "ready" && overview && (
          <section className="landing-head">
            <p className="eyebrow">Administrator overview</p>
            <h1>Operations overview</h1>
            <p className="lead">
              Aggregate counts across accounts, roles, events and universities. Use the navigation to open the area you
              need to run the competition.
            </p>
            <dl className="metric-list">
              <div>
                <dt>Registered accounts</dt>
                <dd>{overview.users_total}</dd>
              </div>
              <div>
                <dt>Competitors</dt>
                <dd>{overview.competitors}</dd>
              </div>
              <div>
                <dt>Guests</dt>
                <dd>{overview.guests}</dd>
              </div>
              <div>
                <dt>Active role assignments</dt>
                <dd>{overview.active_role_assignments}</dd>
              </div>
              <div>
                <dt>Active individual permissions</dt>
                <dd>{overview.active_permission_grants}</dd>
              </div>
              <div>
                <dt>Events</dt>
                <dd>{overview.events}</dd>
              </div>
              <div>
                <dt>Active universities</dt>
                <dd>{overview.universities}</dd>
              </div>
            </dl>
            <div className="actions">
              <Link className="button" to="/admin/events">
                Manage events
              </Link>
              <Link className="button button-secondary" to="/admin/registrations">
                Review registrations
              </Link>
              <Link className="button button-secondary" to="/admin/challenges">
                Manage challenges
              </Link>
            </div>
          </section>
        )}
      </PageShell>
    </>
  );
}
