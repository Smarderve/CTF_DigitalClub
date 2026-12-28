import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { DIGITAL_CLUB_LOGO_HEIGHT, DIGITAL_CLUB_LOGO_TRANSPARENT, DIGITAL_CLUB_LOGO_WIDTH } from "../brand";
import type { CertificateVerification } from "../api/types";
import { errorMessage } from "../format";

function formatIssued(value: string | null): string | null {
  if (!value) return null;
  try {
    return new Date(value).toLocaleDateString(undefined, {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    return value;
  }
}

export default function CertificateVerifyPage() {
  const { reference = "" } = useParams();
  const [data, setData] = useState<CertificateVerification | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotFound(false);
    setError(null);
    try {
      const result = await api.getCertificateVerification(reference);
      setData(result);
    } catch (err) {
      setData(null);
      if (err instanceof ApiError && err.status === 404) {
        setNotFound(true);
      } else {
        setError(errorMessage(err, "The certificate verification service is not available."));
      }
    } finally {
      setLoading(false);
    }
  }, [reference]);

  useEffect(() => {
    void load();
  }, [load]);

  const isValid = data?.valid === true;
  const isSample = data?.sample === true;
  const isRevoked = data?.status === "REVOKED";
  const statusKey = isValid ? "verified" : isSample ? "sample" : isRevoked ? "revoked" : "invalid";
  const statusHeading = isValid
    ? "Certificate verified"
    : isSample
      ? "Sample certificate preview"
      : isRevoked
        ? "Certificate revoked"
        : "Certificate not valid";
  const issued = formatIssued(data?.issued_at ?? null);

  return (
    <main className="cert-verify-page">
      <div className="cert-verify-shell">
        <header className="cert-verify-brand">
          <img
            className="cert-verify-logo"
            src={DIGITAL_CLUB_LOGO_TRANSPARENT}
            alt="KIUT Digital Club"
            width={DIGITAL_CLUB_LOGO_WIDTH}
            height={DIGITAL_CLUB_LOGO_HEIGHT}
          />
          <span className="cert-verify-brand-label">Certificate verification</span>
        </header>

        {loading && (
          <section className="cert-verify-card cert-verify-center" aria-live="polite">
            <h1>Checking certificate…</h1>
            <p>Confirming the verification reference with KIUT Digital Club records.</p>
          </section>
        )}

        {!loading && notFound && (
          <section className="cert-verify-card cert-verify-center">
            <span className="cert-verify-status cert-verify-status-invalid">Not found</span>
            <h1>Certificate not found</h1>
            <p>
              No certificate matches the reference <strong>{reference}</strong>. Check the verification ID printed on
              the certificate and try again.
            </p>
          </section>
        )}

        {!loading && !notFound && error && (
          <section className="cert-verify-card cert-verify-center" role="alert">
            <h1>Verification unavailable</h1>
            <p>{error}</p>
            <button type="button" className="button" onClick={() => void load()}>
              Try again
            </button>
          </section>
        )}

        {!loading && !notFound && !error && data && (
          <section className="cert-verify-card" aria-labelledby="certificate-verify-heading">
            <div className="cert-verify-topline">
              <p className="cert-verify-event">{data.event_name}</p>
              <span className={`cert-verify-status cert-verify-status-${statusKey}`} role="status">
                {statusHeading}
              </span>
            </div>

            <p className="cert-verify-issued-label">{isSample ? "Sample recipient" : "Issued to"}</p>
            <h1 id="certificate-verify-heading" className="cert-verify-name">
              {data.participant_name}
            </h1>
            {data.position_label && <p className="cert-verify-position">{data.position_label}</p>}
            <p className="cert-verify-title">{data.title}</p>

            <dl className="cert-verify-details">
              <div>
                <dt>Recognition</dt>
                <dd>{data.position_label ?? data.category_label}</dd>
              </div>
              <div>
                <dt>Competition</dt>
                <dd>{data.event_name}</dd>
              </div>
              <div>
                <dt>Award date</dt>
                <dd>{data.event_date}</dd>
              </div>
              <div>
                <dt>University / institution</dt>
                <dd>{data.university || "Not recorded"}</dd>
              </div>
              <div>
                <dt>Verification ID</dt>
                <dd className="cert-verify-reference">{data.reference}</dd>
              </div>
              {issued && (
                <div>
                  <dt>Issued on</dt>
                  <dd>{issued}</dd>
                </div>
              )}
            </dl>

            <div className={`cert-verify-note cert-verify-note-${statusKey}`}>
              {isValid && (
                <p>
                  This is an authentic KIUT Cyber Competition certificate issued by KIUT Digital Club. The recipient,
                  category and achievement above match the official issuance record.
                </p>
              )}
              {isSample && (
                <p>
                  This reference belongs to a fictional sample preview. It is not an official award certificate and has
                  no issued credential record.
                </p>
              )}
              {isRevoked && (
                <p>
                  This certificate has been revoked and is no longer valid. It was previously issued under the
                  verification reference {data.reference}.
                </p>
              )}
              {!isValid && !isSample && !isRevoked && (
                <p>This certificate is not currently valid. Contact KIUT Digital Club if you need assistance.</p>
              )}
            </div>
          </section>
        )}

        <footer className="cert-verify-footer">
          <span>KIUT Digital Club · KIUT Cyber Competition</span>
          <Link to="/login">Go to KIUT Cyber Competition</Link>
        </footer>
      </div>
    </main>
  );
}
