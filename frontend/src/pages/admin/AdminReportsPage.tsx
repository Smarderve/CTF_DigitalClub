import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import barChartIcon from "@iconify-icons/lucide/bar-chart-3";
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
      <div className="section-head" data-tour="admin-reports">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>
            <Icon icon={barChartIcon as never} className="admin-heading-icon" width={24} height={24} aria-hidden="true" />
            Reports &amp; exports
          </h1>
        </div>
      </div>
      {loading && <div className="admin-loading" role="status">Loading reports…</div>}
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {message && <div className="alert alert-error" role="alert">{message}</div>}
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
