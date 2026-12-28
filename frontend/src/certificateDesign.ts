import type { CertificateType } from "./api/types";

export interface SampleCertificateTypeOption {
  type: CertificateType;
  label: string;
  title: string;
}

export const SAMPLE_CERTIFICATE_TYPES: SampleCertificateTypeOption[] = [
  {
    type: "COMPETITOR_PARTICIPATION",
    label: "Participation",
    title: "Certificate of Participation",
  },
  {
    type: "GUEST_ATTENDANCE",
    label: "Guest appreciation",
    title: "Certificate of Appreciation",
  },
  {
    type: "WINNER",
    label: "Achievement",
    title: "Certificate of Achievement",
  },
];

export const WINNER_POSITION_OPTIONS: Array<{ position: 1 | 2 | 3; label: string }> = [
  { position: 1, label: "First Place" },
  { position: 2, label: "Second Place" },
  { position: 3, label: "Third Place" },
];

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  // Keep the anchor and object URL alive briefly so the browser can start the download.
  window.setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 10000);
}
