import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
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
  const intervalMs = session?.user.account_category === "GUEST" ? 10000 : 5000;
  const { data, loading, error, refresh } = usePolling(() => api.getLeaderboard(), intervalMs);

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>Leaderboard</h1>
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
        <>
          <section className="ctf-card ctf-leaderboard-card" aria-labelledby="leaderboard-heading">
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
              {data.frozen ? (
                <p className="ctf-muted">
                  The live scoreboard is frozen. Standings appear after the organisers publish the results.
                </p>
              ) : data.competition_status === "UPCOMING" || data.competition_status === "NOT_STARTED" ? (
                <div className="ctf-board-empty">
                  <h3>Standings are not open yet</h3>
                  <p className="ctf-muted">Scores and ranks appear when the competition begins.</p>
                </div>
              ) : (
                <>
                  {data.my_standing && (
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
                      You are hidden from public standings.{" "}
                      <Link to="/settings">Change this in Settings</Link>.
                    </p>
                  )}

                  <p className="ctf-leaderboard-count">
                    {data.leaderboard.count} listed participant
                    {data.leaderboard.count === 1 ? "" : "s"}
                  </p>

                  {data.leaderboard.results.length === 0 ? (
                    <div className="ctf-board-empty">
                      <p className="ctf-muted">No listed participants yet.</p>
                    </div>
                  ) : (
                    <div className="ctf-board" role="table" aria-label="Competition standings">
                      <div className="ctf-board-row ctf-board-head" role="row">
                        <span role="columnheader">Rank</span>
                        <span role="columnheader">Participant</span>
                        <span role="columnheader" className="num">
                          Score
                        </span>
                        <span role="columnheader" className="num">
                          Solved
                        </span>
                      </div>
                      {data.leaderboard.results.map((row) => {
                        const isMe = row.username === data.my_standing?.username;
                        return (
                          <div
                            key={`${row.rank}-${row.username}`}
                            className={`ctf-board-row${isMe ? " is-me" : ""}`}
                            role="row"
                          >
                            <span className="ctf-board-rank" role="cell">
                              #{row.rank}
                            </span>
                            <span className="ctf-board-person" role="cell">
                              <strong>
                                @{row.username}
                                {isMe ? <em>You</em> : null}
                              </strong>
                              <small>{row.university.short_name}</small>
                            </span>
                            <span className="ctf-board-score num" role="cell">
                              {row.points} pts
                            </span>
                            <span className="ctf-board-solves num" role="cell">
                              {row.solves}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <p className="ctf-leaderboard-rule">{data.ranking_rule}</p>
                </>
              )}
            </div>
          </section>
        </>
      )}
    </AppShell>
  );
}
