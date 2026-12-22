import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api/client";
import type { ChallengeItem, DashboardData } from "../api/types";
import AppShell from "../components/AppShell";
import { difficultyLabels, errorMessage, labelFor } from "../format";

const DIFFICULTY_ORDER: Record<string, number> = { EASY: 1, MEDIUM: 2, HARD: 3, EXPERT: 4 };

type SortKey = "DEFAULT" | "POINTS_DESC" | "POINTS_ASC" | "DIFFICULTY" | "TITLE";

function matchesFilters(
  item: ChallengeItem,
  search: string,
  category: string,
  difficulty: string,
) {
  const term = search.trim().toLowerCase();
  if (term) {
    const haystack = `${item.title} ${item.category} ${item.description ?? ""}`.toLowerCase();
    if (!haystack.includes(term)) return false;
  }
  if (category !== "ALL" && item.category !== category) return false;
  if (difficulty !== "ALL" && item.difficulty !== difficulty) return false;
  return true;
}

function sortChallenges(items: ChallengeItem[], sort: SortKey) {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sort === "POINTS_DESC") return (b.current_points ?? 0) - (a.current_points ?? 0);
    if (sort === "POINTS_ASC") return (a.current_points ?? 0) - (b.current_points ?? 0);
    if (sort === "DIFFICULTY") {
      return (
        (DIFFICULTY_ORDER[a.difficulty] ?? 9) - (DIFFICULTY_ORDER[b.difficulty] ?? 9) ||
        a.title.localeCompare(b.title)
      );
    }
    if (sort === "TITLE") return a.title.localeCompare(b.title);
    return 0;
  });
  return copy;
}

export default function ChallengesPage() {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [metadata, setMetadata] = useState<ChallengeItem[]>([]);
  const [available, setAvailable] = useState(true);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [status, setStatus] = useState<"ALL" | "UNSOLVED" | "SOLVED">("ALL");
  const [sort, setSort] = useState<SortKey>("DEFAULT");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const dash = await api.getDashboard();
      setDashboard(dash);
      if (dash.role === "GUEST") {
        if (dash.event) {
          const data = await api.getEventChallengeMetadata(dash.event.slug);
          setMetadata(data.results);
        } else {
          setMetadata([]);
        }
        setChallenges([]);
      } else {
        try {
          const data = await api.getChallenges();
          setAvailable(data.available);
          setMessage(data.message);
          setChallenges(data.challenges);
        } catch (err) {
          if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
            setAvailable(false);
            setMessage(err.message);
            setChallenges([]);
          } else {
            throw err;
          }
        }
      }
      setError("");
    } catch (err) {
      setError(errorMessage(err, "Challenges could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const isGuest = dashboard?.role === "GUEST";

  const categories = useMemo(
    () =>
      Array.from(new Set((isGuest ? metadata : challenges).map((item) => item.category).filter(Boolean))).sort(),
    [challenges, metadata, isGuest],
  );
  const difficulties = useMemo(
    () =>
      Array.from(new Set((isGuest ? metadata : challenges).map((item) => item.difficulty).filter(Boolean))).sort(
        (a, b) => (DIFFICULTY_ORDER[a] ?? 9) - (DIFFICULTY_ORDER[b] ?? 9),
      ),
    [challenges, metadata, isGuest],
  );

  const visibleMetadata = useMemo(
    () => metadata.filter((item) => matchesFilters(item, search, category, difficulty)),
    [metadata, search, category, difficulty],
  );

  const visibleChallenges = useMemo(() => {
    const filtered = challenges.filter((item) => {
      if (!matchesFilters(item, search, category, difficulty)) return false;
      if (status === "SOLVED" && !item.solved) return false;
      if (status === "UNSOLVED" && item.solved) return false;
      return true;
    });
    return sortChallenges(filtered, sort);
  }, [challenges, search, category, difficulty, status, sort]);

  const solvedCount = challenges.filter((item) => item.solved).length;

  return (
    <AppShell>
      <header className="ctf-page-head ctf-page-head-row">
        <div>
          <h1>{isGuest ? "Challenge metadata" : "Challenges"}</h1>
        </div>
        {!isGuest && dashboard && available && challenges.length > 0 && (
          <p className="ctf-challenge-summary">
            {solvedCount} of {challenges.length} solved
          </p>
        )}
      </header>

      {error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {loading && (
        <p className="ctf-muted" role="status">
          Loading challenges…
        </p>
      )}

      {dashboard && isGuest && (
        <>
          <p className="hint ctf-guest-note">
            Guest view shows challenge names, categories and difficulty only. Challenge descriptions, hints and files
            need an approved competitor registration.
          </p>
          {metadata.length === 0 ? (
            <div className="empty-state">No released challenges yet.</div>
          ) : (
            <>
              <div className="ctf-challenge-toolbar" aria-label="Challenge filters">
                <input
                  aria-label="Search challenges"
                  placeholder="Search challenges"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="ALL">All categories</option>
                  {categories.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Difficulty"
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value)}
                >
                  <option value="ALL">All difficulties</option>
                  {difficulties.map((value) => (
                    <option key={value} value={value}>
                      {labelFor(difficultyLabels, value)}
                    </option>
                  ))}
                </select>
              </div>
              {visibleMetadata.length === 0 ? (
                <div className="empty-state">No challenges match these filters.</div>
              ) : (
                <div className="ctf-table-wrap ctf-card ctf-challenge-table-card">
                  <table className="ctf-challenge-table">
                    <thead>
                      <tr>
                        <th scope="col">Title</th>
                        <th scope="col">Category</th>
                        <th scope="col">Difficulty</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleMetadata.map((item) => (
                        <tr key={item.id}>
                          <td>{item.title}</td>
                          <td>{item.category}</td>
                          <td>{labelFor(difficultyLabels, item.difficulty)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </>
      )}

      {dashboard && !isGuest && (
        <>
          {!available && (
            <div className="ctf-card" role="status">
              <div className="ctf-card-body ctf-state-card">
                <p className="ctf-eyebrow">Not available</p>
                <h2>Challenges are locked</h2>
                <p className="ctf-muted">
                  {message || "Challenges become available when the competition begins and your registration is approved."}
                </p>
              </div>
            </div>
          )}

          {available && challenges.length === 0 && !loading && (
            <div className="empty-state">No challenges are released yet. Check again soon.</div>
          )}

          {available && challenges.length > 0 && (
            <>
              <div className="ctf-challenge-toolbar" aria-label="Challenge filters">
                <input
                  aria-label="Search challenges"
                  placeholder="Search challenges"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <select aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
                  <option value="ALL">All categories</option>
                  {categories.map((value) => (
                    <option key={value} value={value}>
                      {value}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Difficulty"
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value)}
                >
                  <option value="ALL">All difficulties</option>
                  {difficulties.map((value) => (
                    <option key={value} value={value}>
                      {labelFor(difficultyLabels, value)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as typeof status)}
                >
                  <option value="ALL">All statuses</option>
                  <option value="UNSOLVED">Unsolved</option>
                  <option value="SOLVED">Solved</option>
                </select>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(event) => setSort(event.target.value as SortKey)}
                >
                  <option value="DEFAULT">Default order</option>
                  <option value="POINTS_DESC">Points: high to low</option>
                  <option value="POINTS_ASC">Points: low to high</option>
                  <option value="DIFFICULTY">Difficulty</option>
                  <option value="TITLE">Title</option>
                </select>
              </div>

              {visibleChallenges.length === 0 ? (
                <div className="empty-state">No challenges match these filters.</div>
              ) : (
                <div className="ctf-challenge-list" aria-label="Challenge list">
                  {visibleChallenges.map((item) => (
                    <Link key={item.id} to={`/challenges/${item.id}`} className={`ctf-challenge-row${item.solved ? " solved" : ""}`}>
                      <div className="ctf-challenge-row-main">
                        <strong>{item.title}</strong>
                        <span className="ctf-challenge-row-meta">
                          <span>{item.category}</span>
                          <span>{labelFor(difficultyLabels, item.difficulty)}</span>
                        </span>
                      </div>
                      <div className="ctf-challenge-row-side">
                        <span className="ctf-challenge-points">{item.current_points ?? 0} pts</span>
                        <span className={`ctf-challenge-state${item.solved ? " solved" : ""}`}>
                          {item.solved ? "Solved" : "Unsolved"}
                        </span>
                        <span className="ctf-challenge-available">Available</span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
