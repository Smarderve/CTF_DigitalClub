import { useEffect, useState } from "react";
import { api } from "../../api/client";
import type { AdminReportCatalogItem } from "../../api/types";

export default function AdminReportsPage() {
  const [reports, setReports] = useState<AdminReportCatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.getAdminReports()
      .then((result) => {
        if (active) setReports(result.results);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Could not load reports");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const exportReport = async (key: string, format: string) => {
    try {
      const { blob, filename } = await api.exportAdminReport(key, format);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Export failed");
    }
  };

  return (
    <div className="admin-page">
      {loading && <div className="admin-loading">Loading reports…</div>}
      {error && <div className="admin-empty">{error}</div>}
      {message && <div className="admin-empty">{message}</div>}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead><tr><th>Report</th><th>Access</th><th>Export</th></tr></thead>
          <tbody>
            {reports.map((report) => (
              <tr key={report.key}>
                <td>{report.label}</td>
                <td>
                  <span className={`admin-pill ${report.allowed ? "success" : "danger"}`}>
                    {report.allowed ? "Allowed" : "Denied"}
                  </span>
                </td>
                <td style={{ display: "flex", gap: 8 }}>
                  <button className="admin-button" disabled={!report.allowed} onClick={() => void exportReport(report.key, "csv")}>CSV</button>
                  <button className="admin-button" disabled={!report.allowed} onClick={() => void exportReport(report.key, "pdf")}>PDF</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
