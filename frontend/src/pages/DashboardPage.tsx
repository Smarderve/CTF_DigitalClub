import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Icon } from "@iconify/react";
import arrowUpRightIcon from "@iconify-icons/lucide/arrow-up-right";
import arrowRightIcon from "@iconify-icons/lucide/arrow-right";
import bellIcon from "@iconify-icons/lucide/bell";
import compassIcon from "@iconify-icons/lucide/compass";
import flagIcon from "@iconify-icons/lucide/flag";
import historyIcon from "@iconify-icons/lucide/history";
import megaphoneIcon from "@iconify-icons/lucide/megaphone";
import rocketIcon from "@iconify-icons/lucide/rocket";
import barChartIcon from "@iconify-icons/lucide/bar-chart-3";
import trophyIcon from "@iconify-icons/lucide/trophy";
import userRoundIcon from "@iconify-icons/lucide/user-round";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { DIGITAL_CLUB_LOGO_HEIGHT, DIGITAL_CLUB_LOGO_TRANSPARENT, DIGITAL_CLUB_LOGO_WIDTH } from "../brand";
import type { ChallengeItem, DashboardActivityItem, DashboardData, DashboardPerformance } from "../api/types";
import AppShell from "../components/AppShell";
import ParticipantAvatar from "../components/ParticipantAvatar";
import {
  ActivityGlyph,
  CategoryGlyph,
  DifficultyGlyph,
  FirstBloodSigil,
  RankEmblem,
  SolvedSigil,
} from "../components/DashboardArt";
import {
  difficultyLabels,
  errorMessage,
  eventStateLabels,
  formatDateTime,
  formatEventDate,
  formatEventTimeRange,
  labelFor,
  registrationStatusLabels,
  statusClass,
  verificationStatusLabels,
} from "../format";

function ShellIcon({ icon, size = 16 }: { icon: unknown; size?: number }) {
  return <Icon icon={icon as never} width={size} height={size} aria-hidden="true" />;
}

function Countdown({ target }: { target: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const remaining = Math.max(0, new Date(target).getTime() - now);
  if (remaining <= 0) return null;
  const days = Math.floor(remaining / 86400000);
  const hours = Math.floor((remaining % 86400000) / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  const seconds = Math.floor((remaining % 60000) / 1000);
  return (
    <div className="ctf-home-countdown" role="timer" aria-label="Time until the event starts">
      {[
        [days, "days"],
        [hours, "hours"],
        [minutes, "minutes"],
        [seconds, "seconds"],
      ].map(([value, label]) => (
        <span key={label}>
          <strong>{String(value).padStart(2, "0")}</strong>
          <small>{label}</small>
        </span>
      ))}
    </div>
  );
}

function PositionValue({ performance }: { performance: DashboardPerformance }) {
  if (performance.position !== null) return <>#{String(performance.position).padStart(2, "0")}</>;
  if (performance.position_reason === "FROZEN") return <>Frozen</>;
  if (performance.position_reason === "HIDDEN") return <>Hidden</>;
  return <>—</>;
}

function positionCaption(performance: DashboardPerformance): string {
  if (performance.position !== null) return "Public competition position";
  if (performance.position_reason === "FROZEN") return "Public standings are frozen · private stats remain live";
  if (performance.position_reason === "HIDDEN") return "Hidden from public standings";
  return "Position not available yet";
}

function ChallengeMeta({ item }: { item: ChallengeItem }) {
  return (
    <div className="ctf-home-ch-meta">
      <DifficultyGlyph difficulty={item.difficulty} size={19} />
      <span>{labelFor(difficultyLabels, item.difficulty)}</span>
      <span className="ctf-home-dot" />
      <span>{item.current_points ?? item.fixed_points ?? 0} pts</span>
    </div>
  );
}

function RecommendedCard({ item }: { item: ChallengeItem }) {
  return (
    <article className="ctf-home-rec-card">
      <div className="ctf-home-rec-top">
        <span className="ctf-home-cat">
          <CategoryGlyph category={item.category} size={20} />
          <span>{item.category}</span>
        </span>
        <span className="ctf-home-open-state">
          <SolvedSigil size={15} completed={false} />
          Open
        </span>
      </div>
      <Link to={`/challenges/${item.id}`} className="ctf-home-rec-title">
        {item.title}
      </Link>
      <ChallengeMeta item={item} />
      <div className="ctf-home-rec-stats">
        <span>
          <strong>{item.solve_count ?? 0}</strong> solves
        </span>
        <span>
          {item.first_blood_username ? (
            <>First Blood: @{item.first_blood_username}</>
          ) : (
            "First Blood open"
          )}
        </span>
      </div>
      <div className="ctf-home-rec-foot">
        <span className="ctf-home-rec-reason">{item.recommendation_reason ?? "Suggested challenge"}</span>
        <Link to={`/challenges/${item.id}`} className="ctf-home-open-link" aria-label={`Open ${item.title}`}>
          Open <ShellIcon icon={arrowUpRightIcon} size={14} />
        </Link>
      </div>
    </article>
  );
}

function NewChallengeCard({ item }: { item: ChallengeItem }) {
  return (
    <article className="ctf-home-new-card">
      <div className="ctf-home-new-head">
        <span className="ctf-home-cat-icon">
          <CategoryGlyph category={item.category} size={22} />
        </span>
        {item.is_new ? <span className="ctf-home-new-badge">New</span> : null}
      </div>
      <span className="ctf-home-new-cat">{item.category}</span>
      <Link to={`/challenges/${item.id}`} className="ctf-home-new-title">
        {item.title}
      </Link>
      <ChallengeMeta item={item} />
      <div className="ctf-home-new-foot">
        <span>{item.published_at ? formatDateTime(item.published_at) : "Published"}</span>
        <Link to={`/challenges/${item.id}`} className="ctf-home-open-link" aria-label={`Open ${item.title}`}>
          <ShellIcon icon={arrowRightIcon} size={15} />
        </Link>
      </div>
    </article>
  );
}

function ActivityRow({ item }: { item: DashboardActivityItem }) {
  return (
    <li className={`ctf-home-activity-row is-${item.type.toLowerCase()}`}>
      <span className="ctf-home-activity-glyph">
        <ActivityGlyph type={item.type} size={17} />
      </span>
      <div className="ctf-home-activity-copy">
        <strong>{item.title}</strong>
        <span>{item.description}</span>
        {item.points > 0 ? <em>+{item.points} pts</em> : null}
      </div>
      <time dateTime={item.created_at}>{formatDateTime(item.created_at)}</time>
    </li>
  );
}

function PerformanceInsights({ performance }: { performance: DashboardPerformance }) {
  const insights = performance.insights;
  const categories = insights.categories.filter((item) => item.total > 0).slice(0, 6);
  const activeDifficulties = insights.difficulties.filter((item) => item.total > 0);
  if (performance.solved === 0) {
    return (
      <div className="ctf-home-empty-insight">
        <SolvedSigil size={22} completed={false} />
        <span>Personal insights appear after your first solve. Your progression rank is already tracking.</span>
      </div>
    );
  }
  return (
    <div className="ctf-home-insights">
      <div className="ctf-home-insight-block">
        <h3>Category completion</h3>
        <div className="ctf-home-cat-bars">
          {categories.map((item) => (
            <div key={item.category} className="ctf-home-cat-bar">
              <div className="ctf-home-cat-bar-label">
                <span>
                  <CategoryGlyph category={item.category} size={15} />
                  {item.category}
                </span>
                <strong>
                  {item.solved}/{item.total}
                </strong>
              </div>
              <div className="ctf-home-bar">
                <span style={{ width: `${item.percent}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="ctf-home-insight-block">
        <h3>Difficulty distribution</h3>
        <div className="ctf-home-diff-grid">
          {activeDifficulties.map((item) => (
            <div key={item.difficulty} className="ctf-home-diff-cell">
              <DifficultyGlyph difficulty={item.difficulty} size={17} />
              <span>{labelFor(difficultyLabels, item.difficulty)}</span>
              <strong>
                {item.solved}/{item.total}
              </strong>
            </div>
          ))}
        </div>
        {insights.first_blood_history.length > 0 ? (
          <div className="ctf-home-fb-history">
            <h3>First Blood history</h3>
            {insights.first_blood_history.map((entry) => (
              <div key={entry.id} className="ctf-home-fb-entry">
                <FirstBloodSigil size={18} />
                <span>{entry.challenge.title}</span>
                <small>{formatDateTime(entry.solved_at)}</small>
              </div>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Panel({
  title,
  subtitle,
  icon,
  action,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  icon?: unknown;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ctf-home-panel${className ? ` ${className}` : ""}`}>
      <header className="ctf-home-panel-head">
        <div>
          <div className="ctf-home-panel-title">
            {icon ? (
              <span className="ctf-home-panel-icon" aria-hidden="true">
                <ShellIcon icon={icon} size={17} />
              </span>
            ) : null}
            <h2>{title}</h2>
          </div>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getDashboard());
    } catch (err) {
      setError(errorMessage(err, "Your dashboard could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const announcementPreviews = useMemo(() => {
    if (!data) return [];
    const official = data.official_announcements ?? [];
    const seen = new Set<number>();
    const rows: Array<{ key: string; title: string; message: string; date: string | null; category: string }> = [];
    official.forEach((item) => {
      seen.add(item.id);
      rows.push({
        key: `official-${item.id}`,
        title: item.title,
        message: item.body,
        date: item.published_at,
        category: "Announcement",
      });
    });
    (data.announcements ?? []).forEach((item) => {
      if (item.announcement_id && seen.has(item.announcement_id)) return;
      rows.push({
        key: `notification-${item.id}`,
        title: item.title || "Update",
        message: item.message || "",
        date: item.published_at ?? item.created_at,
        category: item.category ?? item.kind ?? "Update",
      });
    });
    return rows.sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, 4);
  }, [data]);

  if (loading) {
    return (
      <AppShell>
        <div className="ctf-home ctf-home-loading" role="status">
          <span className="ctf-home-skeleton ctf-home-skeleton--hero" />
          <div className="ctf-home-skeleton-row">
            <span className="ctf-home-skeleton" />
            <span className="ctf-home-skeleton" />
            <span className="ctf-home-skeleton" />
          </div>
          <p className="ctf-muted">Loading your arena…</p>
        </div>
      </AppShell>
    );
  }

  if (error && !data) {
    return (
      <AppShell>
        <div className="ctf-card" role="alert">
          <div className="ctf-card-body ctf-state-card">
            <h1>Dashboard unavailable</h1>
            <p className="ctf-muted">{error}</p>
            <button type="button" className="button" onClick={() => void load()}>
              Try again
            </button>
          </div>
        </div>
      </AppShell>
    );
  }

  if (!data) return null;

  const isGuest = data.role === "GUEST";
  // Challenge participation does not wait for administrator approval: a
  // completed competitor registration (pending review included) is enough.
  const challengeAccess = data.challenge_access ?? data.approved;
  const tourPrefix = isGuest ? "guest" : "competitor";
  const roleLabel = isGuest ? "Guest" : "Challenger";
  const registration = data.registration;
  const event = data.event;
  const workspaceLink = event ? `/events/${event.slug}/workspace` : "/challenges";
  const profileLink = `/participants/${data.username}`;
  const displayName = data.full_name || data.first_name || data.username;
  const frozen = Boolean(data.leaderboard.frozen);
  const performance = data.performance ?? null;
  const progression = performance?.progression ?? null;
  const universityName = data.university ? data.university.short_name || data.university.name : null;
  const challenges = data.challenges;
  const challengeItems = challenges?.items ?? [];
  const recommended = data.recommended_challenges ?? [];
  const newChallenges = data.new_challenges ?? [];
  const activity = data.activity ?? [];
  const statusLabel =
    data.competition_status === "UPCOMING"
      ? "Upcoming"
      : data.competition_status === "ACTIVE"
        ? "Active"
        : data.competition_status === "COMPLETED"
          ? "Completed"
          : "Not started";

  const latestBatchCount = (() => {
    if (newChallenges.length === 0) return 0;
    const first = newChallenges[0].published_at;
    if (!first) return 1;
    const firstDate = new Date(first);
    return newChallenges.filter((item) => {
      if (!item.published_at) return false;
      const date = new Date(item.published_at);
      return (
        Math.abs(date.getTime() - firstDate.getTime()) < 60000 &&
        date.getMinutes() === firstDate.getMinutes() &&
        date.getHours() === firstDate.getHours()
      );
    }).length;
  })();

  return (
    <AppShell>
      <div className="ctf-home">
        {error ? (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <section className="ctf-home-hero" aria-labelledby="home-player-name" data-tour={`${tourPrefix}-dashboard-hero`}>
          <div className="ctf-home-hero-grid" aria-hidden="true" />
          <div className="ctf-home-hero-main">
            <div className="ctf-home-identity">
              <div className="ctf-home-avatar-wrap">
                <span className="ctf-home-avatar-halo" aria-hidden="true" />
                <ParticipantAvatar name={displayName} src={data.avatar_url} variant={data.avatar_variant} size="lg" alt={displayName} className="ctf-home-avatar" />
                <span className="ctf-home-avatar-status" title="Active account" />
              </div>
              <div className="ctf-home-identity-copy">
                <p className="ctf-home-eyebrow">
                  {event?.name ?? "KIUT Cyber Competition"} <span>/</span> {roleLabel}
                </p>
                <h1 id="home-player-name">{displayName}</h1>
                <div className="ctf-home-player-meta">
                  <span>@{data.username}</span>
                  {universityName ? <span>{universityName}</span> : null}
                  {progression ? <span>{progression.tier.label} · Level {progression.level}</span> : null}
                  {!progression ? <span>{isGuest ? "Competition observer" : challengeAccess ? "Competitor" : "Application pending"}</span> : null}
                </div>
                <div className="ctf-home-hero-actions">
                  <Link to={profileLink} className="ctf-home-btn ctf-home-btn--primary">
                    <ShellIcon icon={userRoundIcon} size={15} />
                    View profile
                  </Link>
                  {event ? (
                    <Link to={workspaceLink} className="ctf-home-btn ctf-home-btn--ghost">
                      {isGuest || challengeAccess ? "Open workspace" : "View workspace"}
                      <ShellIcon icon={arrowUpRightIcon} size={15} />
                    </Link>
                  ) : null}
                  {!isGuest && !data.approved ? (
                    <Link to={registration ? "/applications" : "/register"} className="ctf-home-btn ctf-home-btn--ghost">
                      {registration ? "Application details" : "Register"}
                    </Link>
                  ) : null}
                </div>
              </div>
            </div>

            {progression && performance ? (
              <div className="ctf-home-rank-panel" data-tour="competitor-dashboard-progression">
                <div className="ctf-home-rank-art">
                  <RankEmblem rank={progression.tier.key} size={132} />
                </div>
                <div className="ctf-home-rank-copy">
                  <p className="ctf-home-rank-kicker">Player progression</p>
                  <h2>{progression.tier.label}</h2>
                  <p className="ctf-home-rank-desc">{progression.tier.description}</p>
                  <div className="ctf-home-xp-head">
                    <span>Level {progression.level}</span>
                    <span>{progression.xp.toLocaleString()} XP</span>
                  </div>
                  <div
                    className="ctf-home-xp-bar"
                    role="progressbar"
                    aria-label={`Level ${progression.level} progress`}
                    aria-valuemin={0}
                    aria-valuemax={progression.level_xp_required}
                    aria-valuenow={progression.level_xp}
                  >
                    <span style={{ width: `${progression.level_progress_pct}%` }} />
                  </div>
                  <p className="ctf-home-xp-note">
                    {progression.level_xp} / {progression.level_xp_required} XP to level {progression.level + 1}
                    {progression.next_tier
                      ? ` · Next tier ${progression.next_tier.label} · ${progression.next_tier.xp_remaining} XP remaining`
                      : " · Top tier reached"}
                  </p>
                </div>
              </div>
            ) : (
              <div className="ctf-home-rank-panel ctf-home-rank-panel--plain">
                <div className="ctf-home-rank-art">
                  <img src={DIGITAL_CLUB_LOGO_TRANSPARENT} alt="" width={DIGITAL_CLUB_LOGO_WIDTH} height={DIGITAL_CLUB_LOGO_HEIGHT} className="ctf-home-guest-mark" />
                </div>
                <div className="ctf-home-rank-copy">
                  <p className="ctf-home-rank-kicker">{isGuest ? "Guest access" : challengeAccess ? "Competition access" : "Application status"}</p>
                  <h2>{isGuest ? "Observer" : challengeAccess ? "Competitor" : registration ? "Under review" : "Not registered"}</h2>
                  <p className="ctf-home-rank-desc">
                    {isGuest
                      ? "Follow live standings, announcements and the public challenge lineup."
                      : challengeAccess
                        ? "Your progression starts with your first solved challenge."
                        : registration
                          ? "Challenge access opens once your challenger registration is active."
                          : "Register for the competition to start competing."}
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="ctf-home-hero-foot">
            <div className="ctf-home-event-line">
              {event ? (
                <>
                  <span className={`ctf-home-status-dot${data.competition_active ? " is-live" : ""}`} />
                  <strong>{statusLabel}</strong>
                  <span>{formatEventDate(event.starts_at, event.timezone)}</span>
                  {event.starts_at ? <span>{formatEventTimeRange(event.starts_at, event.ends_at, event.timezone)}</span> : null}
                  <span className="ctf-home-event-state">{eventStateLabels[event.state] ?? event.state}</span>
                </>
              ) : (
                <span>No competition is published yet.</span>
              )}
            </div>
            {!isGuest && data.countdown_target ? <Countdown target={data.countdown_target} /> : null}
          </div>
        </section>

        {isGuest ? (
          <div className="ctf-home-layout ctf-home-layout--guest" data-tour="guest-dashboard-overview">
            <div className="ctf-home-main-col">
              <Panel
                title="Competition standings"
                subtitle={frozen ? "Public standings are currently frozen." : "Live public leaderboard snapshot."}
                icon={trophyIcon}
                action={<Link to="/leaderboard" className="ctf-home-panel-link">Full leaderboard <ShellIcon icon={arrowRightIcon} size={14} /></Link>}
              >
                {frozen ? (
                  <p className="ctf-home-empty">The live scoreboard is frozen. Standings appear after the organisers publish the results.</p>
                ) : data.leaderboard.results.length === 0 ? (
                  <p className="ctf-home-empty">No public standings are available yet.</p>
                ) : (
                  <ol className="ctf-home-mini-board">
                    {data.leaderboard.results.slice(0, 6).map((row) => (
                      <li key={row.username}>
                        <span className="ctf-home-mini-rank">#{String(row.rank).padStart(2, "0")}</span>
                        <ParticipantAvatar name={row.full_name || row.username} src={row.avatar_url} variant={row.avatar_variant} size="sm" />
                        <div>
                          <strong>{row.full_name || row.username}</strong>
                          <small>@{row.username}{row.university?.short_name ? ` · ${row.university.short_name}` : ""}</small>
                        </div>
                        <span className="ctf-home-mini-points">{row.points} pts</span>
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
              <Panel title="Explore the competition" subtitle="Guest accounts can view the released challenge lineup." icon={flagIcon}>
                <div className="ctf-home-guest-cta">
                  <div>
                    <strong>{challengeItems.length > 0 ? `${challengeItems.length} challenges are released.` : "Competition lineup"}</strong>
                    <p>Browse challenge metadata. Flag submission and challenge details need a Challenger registration.</p>
                  </div>
                  <Link to="/challenges" className="ctf-home-btn ctf-home-btn--primary">View challenges</Link>
                </div>
              </Panel>
            </div>
            <aside className="ctf-home-side-col">
              <Panel
                title="Announcements"
                icon={megaphoneIcon}
                action={<Link to="/notifications" className="ctf-home-panel-link">All notifications</Link>}
              >
                {announcementPreviews.length === 0 ? (
                  <p className="ctf-home-empty">No announcements yet.</p>
                ) : (
                  <div className="ctf-home-announcements">
                    {announcementPreviews.map((item) => (
                      <article key={item.key}>
                        <span className="ctf-home-announcement-kind">{item.category.replaceAll("_", " ")}</span>
                        <strong>{item.title}</strong>
                        <p>{item.message}</p>
                        <small>{formatDateTime(item.date)}</small>
                      </article>
                    ))}
                  </div>
                )}
              </Panel>
            </aside>
          </div>
        ) : performance && progression ? (
          <>
            <section className="ctf-home-stats" aria-label="Player performance" data-tour="competitor-dashboard-performance">
              <div className="ctf-home-stat ctf-home-stat--position">
                <div className="ctf-home-stat-top">
                  <span className="ctf-home-stat-label">
                    <ShellIcon icon={trophyIcon} size={15} />
                    Competition position
                  </span>
                  <Link to="/leaderboard" className="ctf-home-stat-link">View leaderboard <ShellIcon icon={arrowUpRightIcon} size={13} /></Link>
                </div>
                <strong className="ctf-home-stat-value">
                  <PositionValue performance={performance} />
                </strong>
                <span className="ctf-home-stat-competition-points">
                  {performance.score.toLocaleString()} Competition Points
                </span>
                <span className="ctf-home-stat-note">{positionCaption(performance)}</span>
                <div className="ctf-home-stat-glow" aria-hidden="true" />
              </div>

              <div className="ctf-home-stat ctf-home-stat--solved">
                <div className="ctf-home-stat-top">
                  <span className="ctf-home-stat-label">Challenges solved</span>
                  <SolvedSigil size={21} />
                </div>
                <strong className="ctf-home-stat-value">
                  {performance.solved}
                  <small> / {performance.released}</small>
                </strong>
                <div className="ctf-home-bar">
                  <span style={{ width: `${performance.released ? Math.min(100, (performance.solved / performance.released) * 100) : 0}%` }} />
                </div>
                <span className="ctf-home-stat-note">Unique completed challenges</span>
              </div>

              <div className="ctf-home-stat ctf-home-stat--attempts">
                <div className="ctf-home-stat-top">
                  <span className="ctf-home-stat-label">Flags submitted</span>
                  <span className="ctf-home-attempt-glyph" aria-hidden="true">
                    <ActivityGlyph type="ATTEMPT" size={19} />
                  </span>
                </div>
                <strong className="ctf-home-stat-value">{performance.attempts}</strong>
                <span className="ctf-home-stat-note">
                  {performance.attempts === 0
                    ? "No flag submissions yet"
                    : `${performance.incorrect_submissions} incorrect · ${performance.duplicate_submissions} duplicate`}
                </span>
              </div>

              <div className="ctf-home-stat ctf-home-stat--blood">
                <div className="ctf-home-stat-top">
                  <span className="ctf-home-stat-label">First Bloods</span>
                  <FirstBloodSigil size={24} />
                </div>
                <strong className="ctf-home-stat-value">{performance.first_bloods}</strong>
                <span className="ctf-home-stat-note">
                  {performance.first_bloods === 0 ? "First solver bonus awaits" : "Challenges solved first"}
                </span>
              </div>
            </section>

            {performance.position_reason === "FROZEN" ? (
              <div className="ctf-home-notice" role="status">
                <span className="ctf-home-notice-mark" aria-hidden="true" />
                <div>
                  <strong>Public standings are frozen.</strong>
                  <span> Your score, solves, attempts and progression below come from your private records and remain live.</span>
                </div>
              </div>
            ) : null}
            {performance.position_reason === "HIDDEN" ? (
              <div className="ctf-home-notice" role="status">
                <span className="ctf-home-notice-mark" aria-hidden="true" />
                <div>
                  <strong>You are hidden from public standings.</strong>
                  <span> Your private performance is still tracked here. <Link to="/settings">Change in Settings</Link>.</span>
                </div>
              </div>
            ) : null}

            <div className="ctf-home-layout">
              <div className="ctf-home-main-col">
                <Panel
                  title="Recommended Challenges"
                  subtitle="Selected from available, unsolved challenges by category history, difficulty and your level."
                  icon={compassIcon}
                  action={<Link to="/challenges" className="ctf-home-panel-link">All challenges <ShellIcon icon={arrowRightIcon} size={14} /></Link>}
                  className="ctf-home-panel--recs"
                >
                  {recommended.length === 0 ? (
                    <p className="ctf-home-empty">No unsolved challenges are available right now. New releases will appear here.</p>
                  ) : (
                    <div className="ctf-home-rec-grid">
                      {recommended.map((item) => (
                        <RecommendedCard key={item.id} item={item} />
                      ))}
                    </div>
                  )}
                </Panel>

                {newChallenges.length > 0 ? (
                  <Panel
                    title="New Challenges"
                    icon={rocketIcon}
                    subtitle={
                      latestBatchCount > 1
                        ? `${latestBatchCount} challenges released together · newest first`
                        : "Newest published challenges · newest first"
                    }
                    action={<Link to="/challenges" className="ctf-home-panel-link">Challenge catalogue <ShellIcon icon={arrowRightIcon} size={14} /></Link>}
                    className="ctf-home-panel--new"
                  >
                    <div className="ctf-home-rail" role="list" aria-label="Newly published challenges">
                      {newChallenges.map((item) => (
                        <div role="listitem" key={item.id}>
                          <NewChallengeCard item={item} />
                        </div>
                      ))}
                    </div>
                  </Panel>
                ) : null}

                <Panel
                  title="Performance insights"
                  subtitle="Built from your real solves and the published challenge catalogue."
                  icon={barChartIcon}
                  className="ctf-home-panel--insights"
                >
                  <PerformanceInsights performance={performance} />
                </Panel>
              </div>

              <aside className="ctf-home-side-col">
                <Panel
                  title="Recent Activity"
                  subtitle="Your private solve and submission trail."
                  icon={historyIcon}
                  className="ctf-home-panel--activity"
                >
                  {activity.length === 0 ? (
                    <p className="ctf-home-empty">No activity yet. Open a recommended challenge to start your trail.</p>
                  ) : (
                    <ol className="ctf-home-activity">
                      {activity.slice(0, 9).map((item) => (
                        <ActivityRow key={item.id} item={item} />
                      ))}
                    </ol>
                  )}
                </Panel>

                <Panel
                  title="Announcements"
                  subtitle="Competition updates and platform notices."
                  icon={megaphoneIcon}
                  action={<Link to="/notifications" className="ctf-home-panel-link"><ShellIcon icon={bellIcon} size={14} /> All notifications</Link>}
                  className="ctf-home-panel--announcements"
                >
                  {announcementPreviews.length === 0 ? (
                    <p className="ctf-home-empty">No announcements yet.</p>
                  ) : (
                    <div className="ctf-home-announcements">
                      {announcementPreviews.map((item) => (
                        <article key={item.key}>
                          <span className="ctf-home-announcement-kind">{item.category.replaceAll("_", " ")}</span>
                          <strong>{item.title}</strong>
                          <p>{item.message}</p>
                          <small>{formatDateTime(item.date)}</small>
                        </article>
                      ))}
                    </div>
                  )}
                </Panel>
              </aside>
            </div>
          </>
        ) : (
          <div className="ctf-home-layout">
            <div className="ctf-home-main-col">
              <Panel title={event?.name ?? "Competition overview"} subtitle={data.dashboard_message} icon={flagIcon}>
                <dl className="ctf-home-status-grid">
                  <div>
                    <dt>Application</dt>
                    <dd>
                      {registration ? (
                        <span className={statusClass(registration.status)}>
                          {registrationStatusLabels[registration.status] ?? registration.status}
                        </span>
                      ) : (
                        "Not registered"
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Verification</dt>
                    <dd>
                      {registration
                        ? verificationStatusLabels[registration.verification_status] ?? registration.verification_status
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt>Competition</dt>
                    <dd>{statusLabel}</dd>
                  </div>
                </dl>
                <div className="ctf-home-status-actions">
                  {event ? (
                    <Link className="button" to={workspaceLink}>
                      {challengeAccess ? "Open workspace" : "View workspace"}
                    </Link>
                  ) : null}
                  <Link className="button button-secondary" to={registration ? "/applications" : "/register"}>
                    {registration ? "Application details" : "Register"}
                  </Link>
                </div>
              </Panel>
            </div>
            <aside className="ctf-home-side-col">
              <Panel title="Announcements" icon={megaphoneIcon} action={<Link to="/notifications" className="ctf-home-panel-link">All notifications</Link>}>
                {announcementPreviews.length === 0 ? (
                  <p className="ctf-home-empty">No announcements yet.</p>
                ) : (
                  <div className="ctf-home-announcements">
                    {announcementPreviews.map((item) => (
                      <article key={item.key}>
                        <span className="ctf-home-announcement-kind">{item.category.replaceAll("_", " ")}</span>
                        <strong>{item.title}</strong>
                        <p>{item.message}</p>
                        <small>{formatDateTime(item.date)}</small>
                      </article>
                    ))}
                  </div>
                )}
              </Panel>
            </aside>
          </div>
        )}
      </div>
    </AppShell>
  );
}
