import { useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import awardIcon from "@iconify-icons/lucide/award";
import downloadIcon from "@iconify-icons/lucide/download";
import externalLinkIcon from "@iconify-icons/lucide/external-link";
import eyeIcon from "@iconify-icons/lucide/eye";
import { api } from "../api/client";
import type { CertificateType, OfficialCertificate, OfficialCertificateState } from "../api/types";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import {
  SAMPLE_CERTIFICATE_TYPES,
  WINNER_POSITION_OPTIONS,
  triggerDownload,
} from "../certificateDesign";
import { errorMessage } from "../format";

type Mode = "sample" | "official";

export default function CertificatesPage() {
  const { session } = useAuth();
  const tourTarget = session?.user.account_category === "GUEST" ? "guest-certificates" : "competitor-certificates";
  const [mode, setMode] = useState<Mode>("sample");
  const [sampleType, setSampleType] = useState<CertificateType>("COMPETITOR_PARTICIPATION");
  const [samplePosition, setSamplePosition] = useState<1 | 2 | 3>(1);
  const [official, setOfficial] = useState<OfficialCertificateState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<number | null>(null);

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
  const sampleTitle =
    SAMPLE_CERTIFICATE_TYPES.find((option) => option.type === sampleType)?.title ?? "Certificate";
  const samplePositionValue = sampleType === "WINNER" ? samplePosition : null;
  const samplePreviewUrl = api.certificateSamplePdfUrl(sampleType, samplePositionValue);
  const sampleDownloadUrl = api.certificateSamplePdfUrl(sampleType, samplePositionValue, true);

  const downloadOfficial = async (certificate: OfficialCertificate) => {
    setDownloading(certificate.id);
    setDownloadError(null);
    try {
      const { blob, filename } = await api.downloadCertificatePdf(certificate.id);
      triggerDownload(blob, filename || `kiut-certificate-${certificate.reference}.pdf`);
    } catch (err) {
      setDownloadError(errorMessage(err, "The certificate could not be downloaded."));
    } finally {
      setDownloading(null);
    }
  };

  return (
    <AppShell>
      <header className="ctf-page-head">
        <h1>
          <Icon icon={awardIcon as never} className="ctf-page-heading-icon" width={24} height={24} aria-hidden="true" />
          Certificates
        </h1>
      </header>

      <div className="ctf-mode-tabs" role="tablist" aria-label="Certificate modes" data-tour={tourTarget}>
        <button
          type="button"
          role="tab"
          id="certificate-tab-sample"
          aria-selected={mode === "sample"}
          aria-controls="certificate-panel-sample"
          className={`ctf-mode-tab${mode === "sample" ? " active" : ""}`}
          onClick={() => setMode("sample")}
        >
          <Icon icon={eyeIcon as never} width={16} height={16} aria-hidden="true" />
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
          <Icon icon={awardIcon as never} width={16} height={16} aria-hidden="true" />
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

          <div className="ctf-cert-sample-controls">
            <div className="ctf-cert-sample-group" role="group" aria-label="Sample certificate type">
              {SAMPLE_CERTIFICATE_TYPES.map((option) => (
                <button
                  key={option.type}
                  type="button"
                  className={`ctf-cert-sample-option${sampleType === option.type ? " active" : ""}`}
                  aria-pressed={sampleType === option.type}
                  onClick={() => setSampleType(option.type)}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {sampleType === "WINNER" && (
              <div className="ctf-cert-sample-group" role="group" aria-label="Sample winner position">
                {WINNER_POSITION_OPTIONS.map((option) => (
                  <button
                    key={option.position}
                    type="button"
                    className={`ctf-cert-sample-option${samplePosition === option.position ? " active" : ""}`}
                    aria-pressed={samplePosition === option.position}
                    onClick={() => setSamplePosition(option.position)}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ctf-cert-frame ctf-cert-frame-pdf">
            <iframe
              key={samplePreviewUrl}
              src={samplePreviewUrl}
              title={`${sampleTitle} sample preview`}
              className="ctf-cert-pdf"
            />
          </div>
          <div className="ctf-cert-actions">
            <a className="button" href={sampleDownloadUrl} download={`kiut-certificate-sample-${sampleType.toLowerCase()}.pdf`}>
              <Icon icon={downloadIcon as never} width={16} height={16} aria-hidden="true" />
              Download sample PDF
            </a>
            <a className="button button-secondary" href={samplePreviewUrl} target="_blank" rel="noreferrer">
              <Icon icon={externalLinkIcon as never} width={16} height={16} aria-hidden="true" />
              Open in new tab
            </a>
          </div>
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
                      <div className="ctf-cert-frame ctf-cert-frame-pdf">
                        <iframe
                          src={api.certificatePdfUrl(certificate.id)}
                          title={`${certificate.title} for ${certificate.participant_name}`}
                          className="ctf-cert-pdf"
                        />
                      </div>
                      <div className="ctf-cert-meta">
                        <span>
                          Verification ID <strong>{certificate.reference}</strong>
                        </span>
                        <a href={certificate.verification_url} target="_blank" rel="noreferrer">
                          <Icon icon={externalLinkIcon as never} width={14} height={14} aria-hidden="true" />
                          Open public verification page
                        </a>
                      </div>
                      <div className="ctf-cert-actions">
                        <button
                          type="button"
                          className="button"
                          disabled={downloading !== null}
                          onClick={() => void downloadOfficial(certificate)}
                        >
                          <Icon icon={downloadIcon as never} width={16} height={16} aria-hidden="true" />
                          {downloading === certificate.id ? "Preparing PDF…" : "Download PDF"}
                        </button>
                      </div>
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
