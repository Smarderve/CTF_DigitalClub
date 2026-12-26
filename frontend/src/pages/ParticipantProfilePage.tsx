import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { PublicParticipantProfile } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import ParticipantAvatar from "../components/ParticipantAvatar";

export default function ParticipantProfilePage() {
  const { username } = useParams();
  const { session } = useAuth();
  const [profile, setProfile] = useState<PublicParticipantProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!username) {
        setError("Participant not found.");
        setLoading(false);
        return;
      }
      setLoading(true);
      try {
        const data = await api.getParticipantProfile(username);
        if (!cancelled) {
          setProfile(data);
          setError("");
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Participant profile could not be loaded.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [username]);

  const isSelf = Boolean(session && profile && session.user.username === profile.username);

  return (
    <AppShell>
      <div className="ctf-challenge-back">
        <Link to="/leaderboard">← Back to leaderboard</Link>
      </div>

      {loading && (
        <p className="ctf-muted" role="status">
          Loading participant…
        </p>
      )}

      {!loading && error && (
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h2>Participant unavailable</h2>
            <p className="ctf-muted">{error}</p>
            <Link className="button button-secondary" to="/leaderboard">
              Back to leaderboard
            </Link>
          </div>
        </div>
      )}

      {!loading && !error && profile && (
        <section className="ctf-card ctf-profile-card" aria-labelledby="participant-name">
          <div className="ctf-profile-top">
            <ParticipantAvatar
              name={profile.full_name || profile.username}
              src={profile.avatar_url}
              size="lg"
              alt={`${profile.full_name || profile.username} photo`}
            />
            <div className="ctf-profile-identity">
              <p className="ctf-profile-category">{profile.participation_category}</p>
              <h1 id="participant-name">{profile.full_name || profile.username}</h1>
              <p className="ctf-profile-username">
                @{profile.username}
                {isSelf ? " · You" : ""}
              </p>
              <p className="ctf-profile-university">
                {profile.university ? `${profile.university.short_name} — ${profile.university.name}` : "Institution not set"}
              </p>
            </div>
          </div>

          <div className="ctf-profile-body">
            <dl className="ctf-profile-stats">
              <div>
                <dt>Leaderboard position</dt>
                <dd>{profile.standing ? `#${profile.standing.rank}` : "Not listed"}</dd>
              </div>
              <div>
                <dt>Points</dt>
                <dd>{profile.standing ? `${profile.standing.points} pts` : "—"}</dd>
              </div>
              <div>
                <dt>Challenges solved</dt>
                <dd>{profile.standing ? profile.standing.solves : "—"}</dd>
              </div>
            </dl>
            <p className="ctf-profile-event">{profile.event.name}</p>
          </div>
        </section>
      )}
    </AppShell>
  );
}
