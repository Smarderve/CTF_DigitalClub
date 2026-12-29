import { api } from "../api/client";
import { errorMessage, formatDateTime, formatDuration } from "../format";
import { usePolling } from "../hooks/usePolling";
import ParticipantAvatar from "./ParticipantAvatar";

export default function ChallengeResults({ challengeId }: { challengeId: number }) {
  const { data, loading, error, refresh } = usePolling(
    () => api.getChallengeResults(challengeId),
    5000,
    true,
  );
  const firstBlood = data?.results.find((row) => row.first_blood) ?? null;
  const otherSolvers = data?.results.filter((row) => !row.first_blood) ?? [];

  return (
    <section className="ctf-ch-results" aria-label="Solve history">
      <div className="ctf-ch-results-head">
        <h2>Solve history</h2>
        <button type="button" className="button button-quiet button-small" onClick={refresh}>
          Refresh
        </button>
      </div>

      {loading && !data && (
        <p className="ctf-muted" role="status">
          Loading solve history…
        </p>
      )}
      {Boolean(error) && !data && (
        <div className="ctf-ch-results-error">
          <p className="field-error" role="alert">
            {errorMessage(error, "Solve history could not be loaded.")}
          </p>
          <button type="button" className="button button-secondary button-small" onClick={refresh}>
            Try again
          </button>
        </div>
      )}
      {data?.frozen && (
        <p className="ctf-muted">
          {data.message || "The live scoreboard is frozen. Results appear after the organisers publish them."}
        </p>
      )}
      {data && !data.frozen && data.results.length === 0 && (
        <p className="ctf-muted">No verified solves for this challenge yet. Be the first.</p>
      )}

      {data && !data.frozen && firstBlood && (
        <div className="ctf-first-blood-card">
          <ParticipantAvatar
            name={`@${firstBlood.username}`}
            src={firstBlood.avatar_url}
            variant={firstBlood.avatar_variant}
            size="sm"
          />
          <span className="ctf-first-blood-badge">First Blood</span>
          <strong>@{firstBlood.username}</strong>
          <span className="ctf-first-blood-meta">
            {firstBlood.university?.short_name ? `${firstBlood.university.short_name} · ` : ""}
            Solved in {formatDuration(firstBlood.time_spent_seconds)}
            {" · "}
            {formatDateTime(firstBlood.solved_at)}
          </span>
        </div>
      )}

      {data && !data.frozen && otherSolvers.length > 0 && (
        <div className="ctf-solve-history-list" role="table" aria-label={`Solvers for ${data.challenge.title}`}>
          <div className="ctf-solve-history-row ctf-solve-history-head" role="row">
            <span role="columnheader">Participant</span>
            <span role="columnheader">Time spent</span>
            <span role="columnheader">Solved at</span>
          </div>
          {otherSolvers.map((row, index) => (
            <div key={`${row.username}-${row.solved_at}-${index}`} className="ctf-solve-history-row" role="row">
              <span role="cell" className="ctf-solver-person">
                <ParticipantAvatar
                  name={`@${row.username}`}
                  src={row.avatar_url}
                  variant={row.avatar_variant}
                  size="sm"
                />
                <strong>@{row.username}</strong>
                {row.university?.short_name ? <small> · {row.university.short_name}</small> : null}
              </span>
              <span role="cell">{formatDuration(row.time_spent_seconds)}</span>
              <span role="cell">{formatDateTime(row.solved_at)}</span>
            </div>
          ))}
        </div>
      )}

      {data && !data.frozen && data.results.length > 0 && (
        <p className="ctf-solve-history-count">
          {data.results.length} successful {data.results.length === 1 ? "solver" : "solvers"}
        </p>
      )}
    </section>
  );
}
