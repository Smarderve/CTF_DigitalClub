import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Icon } from "@iconify/react";
import searchIcon from "@iconify-icons/lucide/search";
import { api } from "../../api/client";
import type { AdminSearchResponse } from "../../api/types";

export default function AdminSearchPage() {
  const [params] = useSearchParams();
  const q = params.get("q") || "";
  const [data, setData] = useState<AdminSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (q.trim().length < 2) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    api.adminSearch(q)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Search failed");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [q]);

  return (
    <div className="admin-page">
      <div className="section-head">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>
            <Icon icon={searchIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Global search
          </h1>
        </div>
      </div>
      <div className="admin-card">
        <h2>Search query</h2>
        <p className="muted">Query: {q || "—"}</p>
      </div>
      {loading && <div className="admin-loading" role="status">Searching…</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {data && data.groups.length === 0 && <div className="admin-empty">No matching records.</div>}
      {data?.groups.map((group) => (
        <div className="admin-card" key={group.key}>
          <h2>{group.label}</h2>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>Title</th><th>Details</th><th></th></tr></thead>
              <tbody>
                {group.results.map((result) => (
                  <tr key={`${group.key}-${result.id}`}>
                    <td>{result.title}</td>
                    <td>{result.subtitle}</td>
                    <td><a href={result.url} className="admin-button">Open</a></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
