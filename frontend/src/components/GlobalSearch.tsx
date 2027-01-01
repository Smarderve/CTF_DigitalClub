import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import type { ChallengeItem, ParticipantSearchResult, Session } from "../api/types";
import ParticipantAvatar from "./ParticipantAvatar";

interface Destination {
  to: string;
  label: string;
  description: string;
  keywords: string;
}

function destinationsFor(session: Session | null): Destination[] {
  const items: Destination[] = [
    { to: "/", label: "Home", description: "Your dashboard", keywords: "home dashboard" },
    { to: "/challenges", label: "Challenges", description: "Challenge list", keywords: "challenges ctf flags" },
    { to: "/leaderboard", label: "Leaderboard", description: "Standings", keywords: "leaderboard ranking scores" },
    { to: "/tickets", label: "Tickets", description: "Digital ticket", keywords: "tickets ticket qr" },
    { to: "/certificates", label: "Certificates", description: "Certificates", keywords: "certificates awards" },
    { to: "/settings", label: "Settings", description: "Profile and account", keywords: "settings profile account privacy security" },
  ];
  const permissions = session?.permissions ?? [];
  if (session?.is_administrator || permissions.some((code) => code.startsWith("admin."))) {
    items.push({ to: "/admin", label: "Admin", description: "Administration", keywords: "admin manage events" });
  }
  if (permissions.includes("checkin.perform")) {
    items.push({ to: "/checkin", label: "Check-in", description: "Ticket scanner", keywords: "checkin scanner venue" });
  }
  return items;
}

export default function GlobalSearch({
  open,
  session,
  onClose,
}: {
  open: boolean;
  session: Session | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestId = useRef(0);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ParticipantSearchResult[]>([]);
  const [challengeResults, setChallengeResults] = useState<ChallengeItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  const destinations = useMemo(() => destinationsFor(session), [session]);

  useEffect(() => {
    if (!open) return undefined;
    setQuery("");
    setResults([]);
    setChallengeResults([]);
    setSearchError("");
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const term = query.trim();
    if (term.length < 2) {
      requestId.current += 1;
      setResults([]);
      setChallengeResults([]);
      setSearching(false);
      setSearchError("");
      return undefined;
    }
    const current = ++requestId.current;
    setSearching(true);
    const timer = window.setTimeout(() => {
      const participantRequest = api.searchParticipants(term).then((response) => {
        if (current !== requestId.current) return;
        const seen = new Set<string>();
        const unique = response.results.filter((item) => {
          const key = item.username.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        setResults(unique);
        setSearchError("");
      });
      const challengeRequest =
        typeof api.getChallenges === "function"
          ? api
              .getChallenges({ search: term, page_size: 50 })
              .then((response) => {
                if (current !== requestId.current) return;
                const needle = term.toLowerCase();
                const seen = new Set<number>();
                const ranked = (response.challenges ?? [])
                  .filter((item) => {
                    const fields = [item.title, item.category, item.difficulty, item.slug ?? ""].map((value) => value.toLowerCase());
                    return fields.some((value) => value.includes(needle));
                  })
                  .map((item) => {
                    const fields = [item.title, item.slug ?? ""].map((value) => value.toLowerCase());
                    const rank = fields.some((value) => value === needle)
                      ? 0
                      : fields.some((value) => value.startsWith(needle))
                        ? 1
                        : 2;
                    return { item, rank };
                  })
                  .sort((a, b) => a.rank - b.rank || a.item.title.localeCompare(b.item.title))
                  .filter(({ item }) => {
                    if (seen.has(item.id)) return false;
                    seen.add(item.id);
                    return true;
                  })
                  .slice(0, 6)
                  .map(({ item }) => item);
                setChallengeResults(ranked);
              })
              .catch(() => {
                if (current === requestId.current) setChallengeResults([]);
              })
          : Promise.resolve();
      void Promise.all([participantRequest, challengeRequest])
        .catch(() => {
          if (current !== requestId.current) return;
          setResults([]);
          setSearchError("Participant search is unavailable.");
        })
        .finally(() => {
          if (current === requestId.current) setSearching(false);
        });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const term = query.trim().toLowerCase();
  const visibleDestinations = term
    ? destinations.filter((item) =>
        `${item.label} ${item.description} ${item.keywords}`.toLowerCase().includes(term),
      )
    : destinations;

  function go(to: string) {
    onClose();
    navigate(to);
  }

  return (
    <div className="ctf-search-layer">
      <button type="button" className="ctf-search-backdrop" aria-label="Close search" onClick={onClose} />
      <section className="ctf-search-dialog" role="dialog" aria-modal="true" aria-label="Search">
        <div className="ctf-search-input-row">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m15.5 15.5 4.5 4.5" />
          </svg>
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search pages and participants"
            aria-label="Search pages and participants"
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </div>

        <div className="ctf-search-results">
          {visibleDestinations.length > 0 && (
            <div className="ctf-search-group">
              <p className="ctf-search-label">Pages</p>
              {visibleDestinations.map((item) => (
                <button key={item.to} type="button" className="ctf-search-row" onClick={() => go(item.to)}>
                  <span className="ctf-search-page-icon" aria-hidden="true">
                    {item.label.slice(0, 1)}
                  </span>
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                  </span>
                </button>
              ))}
            </div>
          )}

          {query.trim().length >= 2 && (searching || searchError || challengeResults.length > 0 || results.length > 0 || (!searching && !searchError && results.length === 0)) && (
            <div className="ctf-search-group">
              <p className="ctf-search-label">Challenges</p>
              {searching && challengeResults.length === 0 && <p className="ctf-search-note">Searching…</p>}
              {!searching && challengeResults.length === 0 && <p className="ctf-search-note">No challenge matches this search.</p>}
              {challengeResults.map((item) => (
                <button
                  key={`challenge-${item.id}`}
                  type="button"
                  className="ctf-search-row"
                  onClick={() => go(`/challenges/${item.id}`)}
                >
                  <span className="ctf-search-page-icon" aria-hidden="true">
                    {item.title.slice(0, 1)}
                  </span>
                  <span>
                    <strong>{item.title}</strong>
                    <small>
                      {item.category} · {item.difficulty}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}

          {query.trim().length >= 2 && (
            <div className="ctf-search-group">
              <p className="ctf-search-label">Participants</p>
              {searching && <p className="ctf-search-note">Searching…</p>}
              {!searching && searchError && <p className="ctf-search-note">{searchError}</p>}
              {!searching && !searchError && results.length === 0 && (
                <p className="ctf-search-note">No participant matches this search.</p>
              )}
              {results.map((item) => (
                <button
                  key={item.username}
                  type="button"
                  className="ctf-search-row ctf-search-person"
                  onClick={() => go(`/participants/${item.username}`)}
                >
                  <ParticipantAvatar name={item.full_name || item.username} src={item.avatar_url} variant={item.avatar_variant} size="sm" />
                  <span>
                    <strong>{item.full_name || item.username}</strong>
                    <small>
                      @{item.username}
                      {item.university ? ` · ${item.university.short_name}` : ""} · {item.participation_category}
                      {item.points !== null ? ` · ${item.points} pts` : ""}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
