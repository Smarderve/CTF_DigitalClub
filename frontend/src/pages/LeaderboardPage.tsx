import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import rotateCwIcon from "@iconify-icons/lucide/rotate-cw";
import trophyIcon from "@iconify-icons/lucide/trophy";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import ParticipantAvatar from "../components/ParticipantAvatar";
import {
  errorMessage,
  eventStateLabels,
  formatEventDate,
  formatEventTimeRange,
  statusClass,
} from "../format";
import { usePolling } from "../hooks/usePolling";

export default function LeaderboardPage() {
  const { session } = useAuth();
  const isGuest = session?.user.account_category === "GUEST";
  const tourTarget = isGuest ? "guest-leaderboard" : "competitor-leaderboard";
  const intervalMs = isGuest ? 10000 : 5000;
  const { data, loading, error, refresh } = usePolling(() => api.getLeaderboard(), intervalMs);

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>
          <Icon icon={trophyIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
          Leaderboard
        </h1>
      </header>

      {loading && !data && (
        <div className="ctf-card" role="status">
          <div className="ctf-card-body">
            <p className="ctf-muted">Loading leaderboard…</p>
          </div>
        </div>
      )}

      {Boolean(error) && !data && (
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h2>Leaderboard unavailable</h2>
            <p className="ctf-muted">{errorMessage(error, "The leaderboard could not be loaded.")}</p>
            <button type="button" className="button" onClick={refresh}>
              <Icon icon={rotateCwIcon as never} width={15} height={15} aria-hidden="true" />
              Try again
            </button>
          </div>
        </div>
      )}

      {data && !data.event && (
        <div className="ctf-card">
          <div className="ctf-card-body ctf-state-card">
            <h2>No competition yet</h2>
            <p className="ctf-muted">Standings will appear when a competition is published.</p>
          </div>
        </div>
      )}

      {data?.event && (
        <section className="ctf-card ctf-leaderboard-card" aria-labelledby="leaderboard-heading" data-tour={tourTarget}>
          <div className="ctf-card-head">
            <div>
              <h2 id="leaderboard-heading">{data.event.name}</h2>
              <p>
                {formatEventDate(data.event.starts_at, data.event.timezone)}
                {data.event.starts_at
                  ? ` · ${formatEventTimeRange(data.event.starts_at, data.event.ends_at, data.event.timezone)}`
                  : ""}
              </p>
            </div>
            <span className={statusClass(data.event.state)}>
              {eventStateLabels[data.event.state] ?? data.event.state}
            </span>
          </div>

          <div className="ctf-card-body">
            {data.frozen && (
              <p className="ctf-muted ctf-leaderboard-notice">
                The live scoreboard is frozen. Standings appear after the organisers publish the results.
              </p>
            )}
            {data.my_standing && !data.frozen && (
              <dl className="ctf-performance ctf-leaderboard-you">
                <div>
                  <dt>Your position</dt>
                  <dd>#{data.my_standing.rank}</dd>
                </div>
                <div>
                  <dt>Your score</dt>
                  <dd>{data.my_standing.points} pts</dd>
                </div>
                <div>
                  <dt>Challenges solved</dt>
                  <dd>{data.my_standing.solves}</dd>
                </div>
              </dl>
            )}
            {!data.my_standing && data.hidden_from_standings && (
              <p className="ctf-muted ctf-leaderboard-note">
                You are hidden from public standings. <Link to="/settings?section=privacy">Change this in Settings</Link>.
              </p>
            )}

            <p className="ctf-leaderboard-count">
              {data.leaderboard.count} listed participant
              {data.leaderboard.count === 1 ? "" : "s"}
            </p>

            <div className="ctf-leaderboard-scroll">
              <table className="ctf-leaderboard-table" aria-label="Competition standings">
                <thead>
                  <tr>
                    <th scope="col">Position</th>
                    <th scope="col">Photo</th>
                    <th scope="col">Username</th>
                    <th scope="col">Full name</th>
                    <th scope="col">University / institution</th>
                    <th scope="col" className="num">
                      Points
                    </th>
                    <th scope="col" className="num">
                      Challenges solved
                    </th>
                    <th scope="col" className="num">
                      First Bloods
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.leaderboard.results.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="ctf-leaderboard-empty">
                        {data.frozen
                          ? "Standings are not published yet."
                          : "No standings to show yet."}
                      </td>
                    </tr>
                  ) : (
                    data.leaderboard.results.map((row) => {
                      const isMe = row.username === (session?.user.username ?? data.my_standing?.username);
                      const profileUrl = `/participants/${row.username}`;
                      return (
                        <tr key={row.username} className={isMe ? "is-me" : undefined}>
                          <td className="ctf-leaderboard-rank">#{row.rank}</td>
                          <td>
                            <Link
                              to={profileUrl}
                              className="ctf-leaderboard-avatar-link"
                              aria-label={`View ${row.username}'s profile`}
                            >
                              <ParticipantAvatar
                                name={row.full_name || row.username}
                                src={row.avatar_url}
                                variant={row.avatar_variant}
                                size="sm"
                              />
                            </Link>
                          </td>
                          <td>
                            <div className="ctf-leaderboard-person">
                              <Link to={profileUrl} className="ctf-leaderboard-link">
                                @{row.username}
                              </Link>
                              {isMe && <em className="ctf-you-tag">You</em>}
                            </div>
                          </td>
                          <td>{row.full_name || "—"}</td>
                          <td>
                            {row.university ? (
                              <span title={row.university.name}>{row.university.short_name}</span>
                            ) : (
                              <span className="ctf-muted">—</span>
                            )}
                          </td>
                          <td className="num">{row.points} pts</td>
                          <td className="num">{row.solves}</td>
                          <td className="num">
                            {(row.first_bloods ?? 0) > 0 ? (
                              <span className="ctf-first-blood-mark">First Blood × {row.first_bloods}</span>
                            ) : (
                              <span className="ctf-muted">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <p className="ctf-leaderboard-rule">{data.ranking_rule}</p>
          </div>
        </section>
      )}
    </AppShell>
  );
}
