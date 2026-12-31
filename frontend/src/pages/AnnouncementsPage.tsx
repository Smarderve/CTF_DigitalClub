import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import megaphoneIcon from "@iconify-icons/lucide/megaphone";
import { api } from "../api/client";
import type { OfficialAnnouncement } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { errorMessage, formatDateTime, formatMessageTimestamps } from "../format";

export default function AnnouncementsPage() {
  const { session } = useAuth();
  const isGuest = session?.user.account_category === "GUEST";
  const tourTarget = isGuest ? "guest-announcements" : "competitor-announcements";
  const [items, setItems] = useState<OfficialAnnouncement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await api.getMyAnnouncements();
        if (!cancelled) {
          setItems(data.results as unknown as OfficialAnnouncement[]);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Announcements could not be loaded."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AppShell>
      <header className="ctf-page-head" data-tour={tourTarget}>
        <h1>
          <Icon icon={megaphoneIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
          Announcements
        </h1>
      </header>

      {loading && (
        <p className="ctf-muted" role="status">
          Loading announcements…
        </p>
      )}
      {!loading && error && (
        <div className="alert alert-error" role="alert">
          {error}
        </div>
      )}
      {!loading && !error && items.length === 0 && (
        <section className="ctf-card">
          <div className="ctf-card-body">
            <p className="ctf-card-copy">No announcements yet.</p>
          </div>
        </section>
      )}
      {!loading && !error && items.length > 0 && (
        <div className="ctf-announcement-list">
          {items.map((item) => (
            <article key={item.id} className="ctf-card">
              <div className="ctf-card-body">
                <h2 className="ctf-announcement-title">{item.title}</h2>
                <p className="ctf-announcement-body">{formatMessageTimestamps(item.body)}</p>
                <p className="ctf-announcement-meta">
                  {item.event?.name}
                  {item.published_at ? ` · ${formatDateTime(item.published_at)}` : ""}
                </p>
              </div>
            </article>
          ))}
        </div>
      )}
    </AppShell>
  );
}
