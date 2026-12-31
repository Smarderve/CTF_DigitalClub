import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@iconify/react";
import flagIcon from "@iconify-icons/lucide/flag";
import { api, ApiError } from "../api/client";
import type { ChallengeCategoryItem, ChallengeItem, DashboardData } from "../api/types";
import AppShell from "../components/AppShell";
import { CategoryGlyph, DifficultyGlyph } from "../components/DashboardArt";
import { OFFICIAL_CHALLENGE_CATEGORIES } from "../challengeCategories";
import { difficultyLabels, errorMessage, labelFor } from "../format";

const PAGE_SIZE = 12;
const DIFFICULTY_ORDER: Record<string, number> = { EASY: 1, MEDIUM: 2, HARD: 3, INSANE: 4, EXPERT: 4 };

type SortKey = "DEFAULT" | "POINTS_DESC" | "POINTS_ASC" | "DIFFICULTY" | "POPULARITY" | "SOLVES" | "TITLE";
type StatusFilter = "ALL" | "UNSOLVED" | "SOLVED";

function matchesGuestFilters(item: ChallengeItem, search: string, category: string, categoryName: string, difficulty: string) {
  const term = search.trim().toLowerCase();
  if (term) {
    const haystack = `${item.title} ${item.category} ${item.description ?? ""}`.toLowerCase();
    if (!haystack.includes(term)) return false;
  }
  if (category !== "ALL" && item.category !== categoryName && item.category_slug !== category) return false;
  if (difficulty !== "ALL" && item.difficulty !== difficulty) return false;
  return true;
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
  const [summary, setSummary] = useState({ total: 0, solved: 0, unsolved: 0 });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [difficulty, setDifficulty] = useState("ALL");
  const [points, setPoints] = useState("ALL");
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [sort, setSort] = useState<SortKey>("DEFAULT");

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      setLoading(true);
      try {
        const dash = await api.getDashboard();
        if (cancelled) return;
        setDashboard(dash);
        if (dash.role === "GUEST") {
          if (dash.event) {
            const data = await api.getEventChallengeMetadata(dash.event.slug);
            if (cancelled) return;
            setMetadata(data.results);
          } else {
            setMetadata([]);
          }
          setChallenges([]);
          setCategoryStats([]);
          setLoading(false);
        } else {
          const stats = await api.getChallengeCategories().catch(() => ({ results: [] }));
          if (cancelled) return;
          setCategoryStats(stats.results);
        }
        setError("");
      } catch (err) {
        if (!cancelled) {
          setError(errorMessage(err, "Challenges could not be loaded."));
          setLoading(false);
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!dashboard || dashboard.role === "GUEST") return;
    let cancelled = false;
    const run = async () => {
      setLoading(true);
      try {
        const data = await api.getChallenges({
          page,
          page_size: PAGE_SIZE,
          ...(category !== "ALL" ? { category } : {}),
          ...(difficulty !== "ALL" ? { difficulty } : {}),
          ...(status !== "ALL" ? { status } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(points !== "ALL" ? { points } : {}),
          ...(sort !== "DEFAULT" ? { sort } : {}),
        });
        if (cancelled) return;
        setAvailable(data.available);
        setMessage(data.message);
        setChallenges(data.challenges);
        setPages(data.pages ?? 1);
        setSummary(
          data.summary ?? {
            total: data.total ?? data.challenges.length,
            solved: data.challenges.filter((item) => item.solved).length,
            unsolved: data.challenges.filter((item) => !item.solved).length,
          },
        );
        setError("");
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && (err.status === 403 || err.status === 409)) {
          setAvailable(false);
          setMessage(err.message);
          setChallenges([]);
          setSummary({ total: 0, solved: 0, unsolved: 0 });
        } else {
          setError(errorMessage(err, "Challenges could not be loaded."));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [dashboard, search, category, difficulty, points, status, sort, page]);

  const resetPage = useCallback(() => setPage(1), []);

  const isGuest = dashboard?.role === "GUEST";
  const categoryOptions: ChallengeCategoryItem[] =
    categoryStats.length > 0
      ? categoryStats
      : OFFICIAL_CHALLENGE_CATEGORIES.map((item) => ({
          ...item,
          challenge_count: 0,
          solved_count: 0,
          completion_percent: 0,
          points_total: 0,
        }));
  const activeCategoryName = categoryOptions.find((item) => item.slug === category)?.name ?? "";

  const guestDifficulties = useMemo(
    () =>
      Array.from(new Set(metadata.map((item) => item.difficulty).filter(Boolean))).sort(
        (a, b) => (DIFFICULTY_ORDER[a] ?? 9) - (DIFFICULTY_ORDER[b] ?? 9),
      ),
    [metadata],
  );

  const visibleMetadata = useMemo(
    () => metadata.filter((item) => matchesGuestFilters(item, search, category, activeCategoryName, difficulty)),
    [metadata, search, category, activeCategoryName, difficulty],
  );

  const activeCategoryStat = categoryStats.find(
    (item) => item.slug === category || item.name === category,
  ) ?? null;
  const hasFilters = search.trim() !== "" || category !== "ALL" || difficulty !== "ALL" || points !== "ALL" || status !== "ALL";

  return (
    <AppShell>
      <header className="ctf-page-head ctf-page-head-row">
        <div>
          <h1>
            <Icon icon={flagIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
            {isGuest ? "Challenge metadata" : "Challenges"}
          </h1>
        </div>
        {!isGuest && dashboard && available && summary.total > 0 && (
          <p className="ctf-challenge-summary">
            {summary.solved} of {summary.total} solved · {summary.total} challenges available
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
                  {OFFICIAL_CHALLENGE_CATEGORIES.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Difficulty"
                  value={difficulty}
                  onChange={(event) => setDifficulty(event.target.value)}
                >
                  <option value="ALL">All difficulties</option>
                  {guestDifficulties.map((value) => (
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

          {available && (
            <>
              <div className="ctf-category-grid" aria-label="Challenge categories">
                {categoryOptions.map((stat) => (
                  <button
                    key={stat.slug}
                    type="button"
                    className={`ctf-category-card${activeCategoryStat && activeCategoryStat.slug === stat.slug ? " is-active" : ""}`}
                    aria-pressed={Boolean(activeCategoryStat && activeCategoryStat.slug === stat.slug && category !== "ALL")}
                    onClick={() => {
                      const value = stat.slug;
                      setCategory(category === value ? "ALL" : value);
                      resetPage();
                    }}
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
                  onChange={(event) => {
                    setSearch(event.target.value);
                    resetPage();
                  }}
                />
                <select
                  aria-label="Category"
                  value={category}
                  onChange={(event) => {
                    setCategory(event.target.value);
                    resetPage();
                  }}
                >
                  <option value="ALL">All categories</option>
                  {categoryOptions.map((item) => (
                    <option key={item.slug} value={item.slug}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Difficulty"
                  value={difficulty}
                  onChange={(event) => {
                    setDifficulty(event.target.value);
                    resetPage();
                  }}
                >
                  <option value="ALL">All difficulties</option>
                  {["EASY", "MEDIUM", "HARD", "INSANE", "EXPERT"].map((value) => (
                    <option key={value} value={value}>
                      {labelFor(difficultyLabels, value)}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Points"
                  value={points}
                  onChange={(event) => {
                    setPoints(event.target.value);
                    resetPage();
                  }}
                >
                  <option value="ALL">All points</option>
                  <option value="0-150">0–150 pts</option>
                  <option value="151-250">151–250 pts</option>
                  <option value="251-350">251–350 pts</option>
                  <option value="351-450">351–450 pts</option>
                  <option value="451+">451+ pts</option>
                </select>
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value as StatusFilter);
                    resetPage();
                  }}
                >
                  <option value="ALL">All statuses</option>
                  <option value="UNSOLVED">Incomplete</option>
                  <option value="SOLVED">Completed</option>
                </select>
                <select
                  aria-label="Sort"
                  value={sort}
                  onChange={(event) => {
                    setSort(event.target.value as SortKey);
                    resetPage();
                  }}
                >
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

              {!loading && challenges.length === 0 ? (
                <div className="empty-state">
                  {hasFilters ? "No challenges match these filters." : "No challenges are published yet."}
                </div>
              ) : (
                <>
                  <div className="ctf-challenge-list" aria-label="Challenge list">
                    {challenges.map((item) => (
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
                  {pages > 1 && (
                    <div className="ctf-pagination" aria-label="Challenge pagination">
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={page <= 1 || loading}
                        onClick={() => setPage((value) => Math.max(1, value - 1))}
                      >
                        Previous
                      </button>
                      <span className="ctf-muted">
                        Page {page} of {pages}
                      </span>
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={page >= pages || loading}
                        onClick={() => setPage((value) => Math.min(pages, value + 1))}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </AppShell>
  );
}
