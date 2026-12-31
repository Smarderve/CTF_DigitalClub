import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import flagIcon from "@iconify-icons/lucide/flag";
import { api, ApiError } from "../api/client";
import type { ChallengeCategoryItem, ChallengeItem, DashboardData } from "../api/types";
import AppShell from "../components/AppShell";
import { CategoryGlyph, DifficultyGlyph } from "../components/DashboardArt";
import { difficultyLabels, errorMessage, labelFor } from "../format";

const DIFFICULTY_ORDER: Record<string, number> = { EASY: 1, MEDIUM: 2, HARD: 3, INSANE: 4, EXPERT: 4 };

const POINTS_RANGES: Record<string, [number, number] | null> = {
  ALL: null,
  "0-150": [0, 150],
  "151-250": [151, 250],
  "251-350": [251, 350],
  "351-450": [351, 450],
  "451+": [451, Number.POSITIVE_INFINITY],
};

type SortKey = "DEFAULT" | "POINTS_DESC" | "POINTS_ASC" | "DIFFICULTY" | "POPULARITY" | "SOLVES" | "TITLE";
type StatusFilter = "ALL" | "UNSOLVED" | "SOLVED";

function matchesFilters(
  item: ChallengeItem,
  search: string,
  category: string,
  difficulty: string,
  points: string,
) {
  const term = search.trim().toLowerCase();
  if (term) {
    const haystack = `${item.title} ${item.category} ${item.description ?? ""}`.toLowerCase();
    if (!haystack.includes(term)) return false;
  }
  if (category !== "ALL" && item.category !== category) return false;
  if (difficulty !== "ALL" && item.difficulty !== difficulty) return false;
  const range = POINTS_RANGES[points];
  if (range) {
    const value = item.current_points ?? 0;
    if (value < range[0] || value > range[1]) return false;
  }
  return true;
}

function sortChallenges(items: ChallengeItem[], sort: SortKey) {
  const copy = [...items];
  copy.sort((a, b) => {
    if (sort === "POINTS_DESC") return (b.current_points ?? 0) - (a.current_points ?? 0) || a.title.localeCompare(b.title);
    if (sort === "POINTS_ASC") return (a.current_points ?? 0) - (b.current_points ?? 0) || a.title.localeCompare(b.title);
    if (sort === "DIFFICULTY") {
      return (
        (DIFFICULTY_ORDER[a.difficulty] ?? 9) - (DIFFICULTY_ORDER[b.difficulty] ?? 9) ||
        (a.current_points ?? 0) - (b.current_points ?? 0) ||
        a.title.localeCompare(b.title)
      );
    }
    if (sort === "POPULARITY") {
      return (
        (b.attempt_count ?? 0) - (a.attempt_count ?? 0) ||
        (b.solve_count ?? 0) - (a.solve_count ?? 0) ||
        a.title.localeCompare(b.title)
      );
    }
    if (sort === "SOLVES") {
      return (b.solve_count ?? 0) - (a.solve_count ?? 0) || a.title.localeCompare(b.title);
    }
    if (sort === "TITLE") return a.title.localeCompare(b.title);
    return (a.order ?? 0) - (b.order ?? 0) || a.id - b.id;
  });
  return copy;
}

export default function ChallengesPage() {
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [challenges, setChallenges] = useState<ChallengeItem[]>([]);
  const [metadata, setMetadata] = useState<ChallengeItem[]>([]);
  const [categoryStats, setCategoryStats] = useState<ChallengeCategoryItem[]>([]);
  const [available, setAvailable] = useState(true);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [points, setPoints] = useState("ALL");
  const [status, setStatus] = useState<StatusFilter>("ALL");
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
        setCategoryStats([]);
      } else {
        try {
          const [data, stats] = await Promise.all([
            api.getChallenges(),
            api.getChallengeCategories().catch(() => ({ results: [] })),
          ]);
          setAvailable(data.available);
          setMessage(data.message);
          setChallenges(data.challenges);
          setCategoryStats(stats.results);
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
    () => metadata.filter((item) => matchesFilters(item, search, category, difficulty, points)),
    [metadata, search, category, difficulty, points],
  );

  const visibleChallenges = useMemo(() => {
    const filtered = challenges.filter((item) => {
      if (!matchesFilters(item, search, category, difficulty, points)) return false;
      if (status === "SOLVED" && !item.solved) return false;
      if (status === "UNSOLVED" && item.solved) return false;
      return true;
    });
    return sortChallenges(filtered, sort);
  }, [challenges, search, category, difficulty, points, status, sort]);

  const solvedCount = challenges.filter((item) => item.solved).length;
  const activeCategoryStat = categoryStats.find((item) => item.name === category) ?? null;

  return (
    <AppShell>
      <header className="ctf-page-head ctf-page-head-row">
        <div>
          <h1>
            <Icon icon={flagIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
            {isGuest ? "Challenge metadata" : "Challenges"}
          </h1>
        </div>
        {!isGuest && dashboard && available && challenges.length > 0 && (
          <p className="ctf-challenge-summary">
            {solvedCount} of {challenges.length} solved · {challenges.length} challenges available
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
          <p className="hint ctf-guest-note" data-tour="guest-challenge-metadata">
            Guest view shows challenge names, categories and difficulty only. Challenge descriptions, hints and files
            need a competitor registration.
          </p>
          {metadata.length === 0 ? (
            <div className="empty-state">No challenges yet.</div>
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
                          <td>
                            <span className="ctf-meta-with-icon">
                              <CategoryGlyph category={item.category} size={15} />
                              {item.category}
                            </span>
                          </td>
                          <td>
                            <span className="ctf-meta-with-icon">
                              <DifficultyGlyph difficulty={item.difficulty} size={15} />
                              {labelFor(difficultyLabels, item.difficulty)}
                            </span>
                          </td>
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
                <h2>Challenges are not available</h2>
                <p className="ctf-muted">{message || "Challenges are not available for this event."}</p>
              </div>
            </div>
          )}

          {available && challenges.length === 0 && !loading && (
            <div className="empty-state">No challenges are published yet.</div>
          )}

          {available && challenges.length > 0 && (
            <>
              <div className="ctf-category-grid" aria-label="Challenge categories">
                {(categoryStats.length > 0
                  ? categoryStats
                  : categories.map((name, index) => ({
                      order: index,
                      name,
                      description: "",
                      challenge_count: challenges.filter((item) => item.category === name).length,
                      solved_count: challenges.filter((item) => item.category === name && item.solved).length,
                      completion_percent: 0,
                      points_total: 0,
                    }))
                ).map((stat) => (
                  <button
                    key={stat.name}
                    type="button"
                    className={`ctf-category-card${category === stat.name ? " is-active" : ""}`}
                    aria-pressed={category === stat.name}
                    onClick={() => setCategory(category === stat.name ? "ALL" : stat.name)}
                  >
                    <span className="ctf-category-card-head">
                      <span className="ctf-category-card-icon" aria-hidden="true">
                        <CategoryGlyph category={stat.name} size={19} />
                      </span>
                      <strong>{stat.name}</strong>
                      <span className="ctf-category-card-count">{stat.challenge_count}</span>
                    </span>
                    {stat.description ? <span className="ctf-category-card-desc">{stat.description}</span> : null}
                    <span className="ctf-category-card-stats">
                      {stat.solved_count}/{stat.challenge_count} solved
                      {stat.challenge_count > 0
                        ? ` · ${Math.round((stat.solved_count / stat.challenge_count) * 100)}%`
                        : ""}
                    </span>
                  </button>
                ))}
              </div>

              <div className="ctf-challenge-toolbar" aria-label="Challenge filters" data-tour="competitor-challenge-filters">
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
                <select aria-label="Points" value={points} onChange={(event) => setPoints(event.target.value)}>
                  <option value="ALL">All points</option>
                  <option value="0-150">100–150 pts</option>
                  <option value="151-250">151–250 pts</option>
                  <option value="251-350">251–350 pts</option>
                  <option value="351-450">351–450 pts</option>
                  <option value="451+">451+ pts</option>
                </select>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => setStatus(event.target.value as StatusFilter)}
                >
                  <option value="ALL">All statuses</option>
                  <option value="UNSOLVED">Incomplete</option>
                  <option value="SOLVED">Completed</option>
                </select>
                <select aria-label="Sort" value={sort} onChange={(event) => setSort(event.target.value as SortKey)}>
                  <option value="DEFAULT">Default order</option>
                  <option value="POINTS_DESC">Points: high to low</option>
                  <option value="POINTS_ASC">Points: low to high</option>
                  <option value="DIFFICULTY">Difficulty</option>
                  <option value="POPULARITY">Popularity</option>
                  <option value="SOLVES">Solve count</option>
                  <option value="TITLE">Title</option>
                </select>
              </div>

              {category !== "ALL" && activeCategoryStat && (
                <p className="ctf-category-summary">
                  <strong>{activeCategoryStat.name}</strong> — {activeCategoryStat.description} ·{" "}
                  {activeCategoryStat.solved_count} of {activeCategoryStat.challenge_count} completed
                </p>
              )}

              {visibleChallenges.length === 0 ? (
                <div className="empty-state">No challenges match these filters.</div>
              ) : (
                <div className="ctf-challenge-list" aria-label="Challenge list">
                  {visibleChallenges.map((item) => (
                    <Link
                      key={item.id}
                      to={`/challenges/${item.id}`}
                      className={`ctf-challenge-row${item.solved ? " solved" : ""}`}
                    >
                      <div className="ctf-challenge-row-main">
                        <strong>{item.title}</strong>
                        <span className="ctf-challenge-row-meta">
                          <span className="ctf-meta-with-icon">
                            <CategoryGlyph category={item.category} size={15} />
                            {item.category}
                          </span>
                          <span className="ctf-meta-with-icon">
                            <DifficultyGlyph difficulty={item.difficulty} size={15} />
                            {labelFor(difficultyLabels, item.difficulty)}
                          </span>
                          <span>{item.solve_count ?? 0} solves</span>
                        </span>
                      </div>
                      <div className="ctf-challenge-row-side">
                        <span className="ctf-challenge-points">{item.current_points ?? 0} pts</span>
                        {item.first_blood_at ? <span className="ctf-first-blood-mark">First Blood claimed</span> : null}
                        <span className={`ctf-challenge-state${item.solved ? " solved" : ""}`}>
                          {item.solved ? "Completed" : "Incomplete"}
                        </span>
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
