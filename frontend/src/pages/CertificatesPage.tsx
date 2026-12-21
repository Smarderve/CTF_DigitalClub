import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { OfficialCertificate, OfficialCertificateState } from "../api/types";
import AppShell from "../components/AppShell";
import {
  SAMPLE_CERTIFICATE_DATA,
  buildCertificateSvg,
  downloadCertificatePdf,
  downloadCertificatePng,
  officialCertificateToView,
} from "../certificateDesign";
import { errorMessage } from "../format";

type Mode = "sample" | "official";

function certificatePreviewSrc(certificate: OfficialCertificate) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    buildCertificateSvg(officialCertificateToView(certificate)),
  )}`;
}

export default function CertificatesPage() {
  const [mode, setMode] = useState<Mode>("sample");
  const [official, setOfficial] = useState<OfficialCertificateState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await api.getMyCertificates();
        if (!cancelled) {
          setOfficial(data.official);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(errorMessage(err, "Certificate information could not be loaded."));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const certificates = official?.certificates ?? [];

  const downloadOfficial = async (certificate: OfficialCertificate, format: "png" | "pdf") => {
    const key = `${certificate.id}-${format}`;
    setDownloading(key);
    setDownloadError(null);
    try {
      const view = officialCertificateToView(certificate);
      const base = `kiut-ctf-certificate-${certificate.reference}`;
      if (format === "png") await downloadCertificatePng(view, `${base}.png`);
      else await downloadCertificatePdf(view, `${base}.pdf`);
    } catch (err) {
      setDownloadError(errorMessage(err, "The certificate could not be downloaded."));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>Certificates</h1>
      </header>

      <div className="ctf-mode-tabs" role="tablist" aria-label="Certificate modes">
        <button
          type="button"
          role="tab"
          id="certificate-tab-sample"
          aria-selected={mode === "sample"}
          aria-controls="certificate-panel-sample"
          className={`ctf-mode-tab${mode === "sample" ? " active" : ""}`}
          onClick={() => setMode("sample")}
        >
          Sample preview
        </button>
        <button
          type="button"
          role="tab"
          id="certificate-tab-official"
          aria-selected={mode === "official"}
          aria-controls="certificate-panel-official"
          className={`ctf-mode-tab${mode === "official" ? " active" : ""}`}
          onClick={() => setMode("official")}
        >
          Official certificates
        </button>
      </div>

      {mode === "sample" && (
        <section
          id="certificate-panel-sample"
          role="tabpanel"
          aria-labelledby="certificate-tab-sample"
          className="ctf-cert-panel"
        >
          <div className="ctf-cert-notice ctf-cert-notice-sample" role="note">
            <strong>SAMPLE / DEMONSTRATION only.</strong> Fictional participant and university details. This preview is
            not an official KIUT Digital Club award.
          </div>
          <div className="ctf-cert-frame">
            <img
              src="/certificates/sample-certificate.png"
              alt="Sample landscape certificate for demonstration: Competitor Participation Certificate awarded to Amani Z. Mfano, Sample Participant."
              width={1600}
              height={1131}
            />
          </div>
          <div className="ctf-cert-actions">
            <a
              className="button"
              href="/certificates/sample-certificate.png"
              download="kiut-ctf-sample-certificate.png"
            >
              Download PNG
            </a>
            <a
              className="button button-secondary"
              href="/certificates/sample-certificate.pdf"
              download="kiut-ctf-sample-certificate.pdf"
            >
              Download PDF
            </a>
          </div>
          <p className="ctf-muted ctf-cert-caption">
            {SAMPLE_CERTIFICATE_DATA.eventName} · {SAMPLE_CERTIFICATE_DATA.eventDate} · Sample reference{" "}
            {SAMPLE_CERTIFICATE_DATA.reference}
          </p>
        </section>
      )}

      {mode === "official" && (
        <section
          id="certificate-panel-official"
          role="tabpanel"
          aria-labelledby="certificate-tab-official"
          className="ctf-cert-panel"
        >
          {loading && (
            <p className="ctf-muted" role="status">
              Checking certificate eligibility…
            </p>
          )}
          {!loading && error && (
            <div className="alert alert-error" role="alert">
              {error}
            </div>
          )}
          {!loading && !error && official && (!official.available || certificates.length === 0) && (
            <div className="ctf-card ctf-cert-unavailable" role="status">
              <div className="ctf-card-body">
                <h2 className="ctf-ticket-gate-title">Official certificates not yet available</h2>
                <p className="ctf-card-copy ctf-ticket-gate-copy">
                  {official.reason ||
                    "Official certificates become available after the competition is completed and final results are authorized."}
                </p>
              </div>
            </div>
          )}
          {!loading && !error && official?.available && certificates.length > 0 && (
            <>
              <div className="ctf-cert-list">
                {certificates.map((certificate) => {
                  const isWinner = certificate.certificate_type === "WINNER";
                  return (
                    <article
                      key={certificate.id}
                      className="ctf-cert-item"
                      data-certificate-type={certificate.certificate_type}
                    >
                      <div className="ctf-cert-item-head">
                        <h2 className="ctf-cert-item-title">{certificate.title}</h2>
                        {isWinner && certificate.position_label && (
                          <span className="ctf-cert-position">{certificate.position_label}</span>
                        )}
                      </div>
                      <div className="ctf-cert-frame">
                        <img
                          src={certificatePreviewSrc(certificate)}
                          alt={`${certificate.title} for ${certificate.participant_name}`}
                          width={1600}
                          height={1131}
                        />
                      </div>
                      <div className="ctf-cert-actions">
                        <button
                          type="button"
                          className="button"
                          disabled={downloading !== null}
                          onClick={() => void downloadOfficial(certificate, "png")}
                        >
                          {downloading === `${certificate.id}-png` ? "Preparing PNG…" : "Download PNG"}
                        </button>
                        <button
                          type="button"
                          className="button button-secondary"
                          disabled={downloading !== null}
                          onClick={() => void downloadOfficial(certificate, "pdf")}
                        >
                          {downloading === `${certificate.id}-pdf` ? "Preparing PDF…" : "Download PDF"}
                        </button>
                      </div>
                      <p className="ctf-muted ctf-cert-caption">
                        Issued by the backend to {certificate.participant_name} · {certificate.university} ·{" "}
                        {certificate.event_name}
                        {certificate.position_label ? ` · ${certificate.position_label}` : ""} · Reference{" "}
                        {certificate.reference}
                      </p>
                    </article>
                  );
                })}
              </div>
              {downloadError && (
                <p className="field-error" role="alert">
                  {downloadError}
                </p>
              )}
            </>
          )}
        </section>
      )}
    </AppShell>
  );
}
