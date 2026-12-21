import { useState } from "react";
import { api } from "../api/client";
import { formatDateTime, errorMessage } from "../format";
import { usePolling } from "../hooks/usePolling";

export default function ChallengeResults({
  challengeId,
  defaultOpen = false,
}: {
  challengeId: number;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const { data, loading, error, refresh } = usePolling(
    () => api.getChallengeResults(challengeId),
    5000,
    open,
  );

  return (
    <div className="ctf-ch-results">
      <button
        type="button"
        className="button button-secondary button-small"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? "Hide results" : "View results"}
      </button>

      {open && (
        <div className="ctf-ch-results-panel" aria-live="polite">
          {loading && !data && (
            <p className="ctf-muted" role="status">
              Loading challenge results…
            </p>
          )}
          {Boolean(error) && !data && (
            <div className="ctf-ch-results-error">
              <p className="field-error" role="alert">
                {errorMessage(error, "Challenge results could not be loaded.")}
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
            <p className="ctf-muted">No verified solves for this challenge yet.</p>
          )}
          {data && !data.frozen && data.results.length > 0 && (
            <div className="ctf-board" role="table" aria-label={`Results for ${data.challenge.title}`}>
              <div className="ctf-board-row ctf-board-head" role="row">
                <span role="columnheader">Rank</span>
                <span role="columnheader">Participant</span>
                <span role="columnheader" className="num">
                  Score
                </span>
              </div>
              {data.results.map((row) => (
                <div key={`${row.rank}-${row.username}`} className="ctf-board-row" role="row">
                  <span className="ctf-board-rank" role="cell">
                    #{row.rank}
                  </span>
                  <span className="ctf-board-person" role="cell">
                    <strong>@{row.username}</strong>
                    <small>
                      {row.university?.short_name ?? "—"}
                      {row.first_blood ? " · First blood" : ""} · {formatDateTime(row.solved_at)}
                    </small>
                  </span>
                  <span className="ctf-board-score num" role="cell">
                    {row.points} pts
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
