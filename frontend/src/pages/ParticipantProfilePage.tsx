import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ParticipantAchievement, PublicParticipantProfile } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import ParticipantAvatar from "../components/ParticipantAvatar";
import {
  AchievementBadge,
  ActivityGlyph,
  FirstBloodSigil,
  RankEmblem,
} from "../components/DashboardArt";
import { formatDateTime } from "../format";

function achievementBadgeType(item: ParticipantAchievement) {
  if (item.type === "FIRST_BLOOD" || item.achievement === "FIRST_BLOOD") return "first-blood" as const;
  if (item.type === "TIER") return "crown" as const;
  if (item.type === "LEVEL") return "star" as const;
  return "medal" as const;
}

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
              variant={profile.avatar_variant}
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
            <div className="ctf-profile-systems">
              <section className="ctf-profile-panel ctf-profile-panel--progression" aria-labelledby="profile-progression-heading">
                <div className="ctf-profile-emblem">
                  <RankEmblem rank={profile.progression.tier.key} size={96} />
                </div>
                <div className="ctf-profile-panel-copy">
                  <p className="ctf-profile-panel-kicker">Player progression</p>
                  <h2 id="profile-progression-heading">{profile.progression.tier.label}</h2>
                  <p className="ctf-profile-level">Level {profile.progression.level}</p>
                  <p className="ctf-profile-tier-desc">{profile.progression.tier.description}</p>
                  <div className="ctf-home-xp-head ctf-profile-xp-head">
                    <span>{profile.progression.xp.toLocaleString()} total XP</span>
                    <span>
                      {profile.progression.level_xp} / {profile.progression.level_xp_required} XP
                    </span>
                  </div>
                  <div
                    className="ctf-home-xp-bar"
                    role="progressbar"
                    aria-label={`Level ${profile.progression.level} progress`}
                    aria-valuemin={0}
                    aria-valuemax={profile.progression.level_xp_required}
                    aria-valuenow={profile.progression.level_xp}
                  >
                    <span style={{ width: `${profile.progression.level_progress_pct}%` }} />
                  </div>
                  <p className="ctf-profile-next-tier">
                    Progress to Level {profile.progression.level + 1} · {profile.progression.level_xp_remaining} XP remaining
                  </p>
                  <p className="ctf-profile-next-tier">
                    {profile.progression.next_tier
                      ? `Next tier: ${profile.progression.next_tier.label} · ${profile.progression.next_tier.xp_remaining} XP remaining`
                      : "Top progression tier reached"}
                  </p>
                </div>
              </section>

              <section className="ctf-profile-panel ctf-profile-panel--competition" aria-labelledby="profile-competition-heading">
                <p className="ctf-profile-panel-kicker">Competition position</p>
                <h2 id="profile-competition-heading">
                  {profile.competition.position !== null ? `#${profile.competition.position}` : "Not listed"}
                </h2>
                <p className="ctf-profile-competition-points">
                  {profile.competition.points !== null
                    ? `${profile.competition.points.toLocaleString()} Competition Points`
                    : profile.competition.frozen
                      ? "Public standings are frozen"
                      : "Competition points unavailable"}
                </p>
                <Link to="/leaderboard" className="ctf-profile-leaderboard-link">
                  View leaderboard →
                </Link>
                <dl className="ctf-profile-stats ctf-profile-stats--competition">
                  <div>
                    <dt>Challenges solved</dt>
                    <dd>{profile.competition.solved}</dd>
                  </div>
                  <div>
                    <dt>Flags submitted</dt>
                    <dd>{profile.competition.flags_submitted}</dd>
                  </div>
                  <div>
                    <dt>First Bloods</dt>
                    <dd>{profile.competition.first_bloods}</dd>
                  </div>
                </dl>
              </section>
            </div>

            <div className="ctf-profile-sections">
              <section className="ctf-profile-section" aria-labelledby="profile-first-bloods-heading">
                <div className="ctf-profile-section-head">
                  <FirstBloodSigil size={24} />
                  <div>
                    <h3 id="profile-first-bloods-heading">First Blood achievements</h3>
                    <p>Challenges where this participant was the first solver.</p>
                  </div>
                </div>
                {profile.first_blood_achievements.length === 0 ? (
                  <p className="ctf-muted ctf-profile-empty">No First Blood achievements yet.</p>
                ) : (
                  <ul className="ctf-profile-fb-list">
                    {profile.first_blood_achievements.map((item) => (
                      <li key={item.id}>
                        <FirstBloodSigil size={22} />
                        <div>
                          <strong>{item.challenge.title}</strong>
                          <span>{item.challenge.category}</span>
                        </div>
                        <time dateTime={item.solved_at}>{formatDateTime(item.solved_at)}</time>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="ctf-profile-section" aria-labelledby="profile-history-heading">
                <div className="ctf-profile-section-head">
                  <span className="ctf-profile-history-mark" aria-hidden="true">
                    <ActivityGlyph type="RANK" size={18} />
                  </span>
                  <div>
                    <h3 id="profile-history-heading">Achievement history</h3>
                    <p>Real progression milestones from solved challenges and progression awards.</p>
                  </div>
                </div>
                {profile.achievement_history.length === 0 ? (
                  <p className="ctf-muted ctf-profile-empty">Progression milestones appear after the first solve.</p>
                ) : (
                  <ol className="ctf-profile-history">
                    {profile.achievement_history.map((item) => (
                      <li key={String(item.id)}>
                        <span className="ctf-profile-history-art" aria-hidden="true">
                          <AchievementBadge variant={achievementBadgeType(item)} size={30} />
                        </span>
                        <div>
                          <strong>{item.title}</strong>
                          {item.description ? <span>{item.description}</span> : null}
                        </div>
                        <time dateTime={item.created_at ?? item.solved_at}>{formatDateTime(item.created_at ?? item.solved_at)}</time>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <p className="ctf-profile-event">{profile.event.name}</p>
          </div>
        </section>
      )}
    </AppShell>
  );
}
