import type { OfficialCertificate } from "./api/types";

export interface CertificateViewData {
  mode: "SAMPLE" | "OFFICIAL";
  title: string;
  participantName: string;
  university: string;
  eventName: string;
  eventDate: string;
  category: string;
  wording: string;
  reference?: string;
  issuedAt?: string;
  designations?: string[];
}

export const SAMPLE_CERTIFICATE_DATA: CertificateViewData = {
  mode: "SAMPLE",
  title: "Competitor Participation Certificate",
  participantName: "Amani Z. Mfano (Sample Participant)",
  university: "Sample University — Demonstration Only",
  eventName: "KIUT Cyber CTF 2026 — Sample Preview",
  eventDate: "21 December 2026",
  category: "Sample Competitor",
  wording: "This is a fictional sample certificate for testing preview and download features. It is not an official award.",
  reference: "SAMPLE-DEMO-0000",
  designations: ["Authorised Signatory", "Event Coordinator"],
};

const BRAND = {
  green: "#06ac6a",
  greenDark: "#047a4a",
  blue: "#13a9e3",
  blueDark: "#08658e",
  pale: "#ebfaf4",
  paper: "#fffdf8",
  ink: "#12202a",
  muted: "#51606b",
  line: "#cfe9df",
};

function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) {
      line = word;
    } else if ((line + " " + word).length <= maxChars) {
      line += " " + word;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function buildCertificateSvg(data: CertificateViewData): string {
  const sample = data.mode === "SAMPLE";
  const titleFontSize = data.title.length > 32 ? 56 : data.title.length > 24 ? 64 : 76;
  const wordingLines = wrapText(data.wording, 64);
  const wordingSvg = wordingLines
    .map(
      (line, index) =>
        `<text x="800" y="${635 + index * 40}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="28" fill="${BRAND.ink}">${esc(line)}</text>`,
    )
    .join("");
  const eventOffset = 635 + wordingLines.length * 40 + 14;
  const designations = data.designations ?? ["Authorised Signatory", "Event Coordinator"];
  const designationSvg = designations
    .slice(0, 2)
    .map((label, index) => {
      const x = 980 + index * 340;
      return `
        <line x1="${x}" y1="892" x2="${x + 250}" y2="892" stroke="${BRAND.ink}" stroke-width="1.5" opacity="0.65" />
        <text x="${x + 125}" y="926" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="20" fill="${BRAND.muted}">${esc(label)}</text>`;
    })
    .join("");

  const watermark = sample
    ? `
      <g opacity="0.08" transform="rotate(-28 800 565)">
        <text x="800" y="620" text-anchor="middle" font-family="Arial Black, Arial, sans-serif" font-size="190" font-weight="900" fill="#b91c1c" letter-spacing="18">SAMPLE</text>
      </g>`
    : "";

  const sampleBadge = sample
    ? `
      <g>
        <rect x="470" y="158" width="660" height="50" rx="25" fill="#fff1f2" stroke="#b91c1c" stroke-width="2" />
        <text x="800" y="191" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="21" font-weight="700" fill="#b91c1c" letter-spacing="2">SAMPLE / DEMONSTRATION — NOT AN OFFICIAL AWARD</text>
      </g>`
    : `
      <g>
        <rect x="560" y="160" width="480" height="46" rx="23" fill="${BRAND.pale}" stroke="${BRAND.green}" stroke-width="1.5" />
        <text x="800" y="190" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="19" font-weight="700" fill="${BRAND.greenDark}" letter-spacing="2.5">OFFICIAL CERTIFICATE</text>
      </g>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1131" viewBox="0 0 1600 1131" role="img" aria-label="${esc(data.title)} — ${esc(data.participantName)}">
  <defs>
    <linearGradient id="paper" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" />
      <stop offset="0.55" stop-color="${BRAND.paper}" />
      <stop offset="1" stop-color="${BRAND.pale}" />
    </linearGradient>
    <linearGradient id="brandLine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${BRAND.green}" />
      <stop offset="1" stop-color="${BRAND.blue}" />
    </linearGradient>
    <pattern id="cornerPattern" width="28" height="28" patternUnits="userSpaceOnUse">
      <circle cx="4" cy="4" r="2" fill="${BRAND.blue}" opacity="0.18" />
    </pattern>
  </defs>

  <rect width="1600" height="1131" fill="url(#paper)" />
  <rect x="28" y="28" width="1544" height="1075" fill="none" stroke="${BRAND.greenDark}" stroke-width="10" />
  <rect x="48" y="48" width="1504" height="1035" fill="none" stroke="${BRAND.blue}" stroke-width="2" />
  <rect x="60" y="60" width="180" height="180" fill="url(#cornerPattern)" />
  <rect x="1360" y="891" width="180" height="180" fill="url(#cornerPattern)" />

  <!-- Brand masthead -->
  <g>
    <circle cx="108" cy="112" r="34" fill="${BRAND.green}" />
    <path d="M92 125 C92 105, 104 92, 124 90 C122 108, 112 122, 92 125 Z" fill="#ffffff" />
    <circle cx="121" cy="94" r="3.4" fill="${BRAND.greenDark}" />
    <text x="156" y="108" font-family="Arial, Helvetica, sans-serif" font-size="28" font-weight="800" fill="${BRAND.ink}" letter-spacing="2.2">KIUT DIGITAL CLUB</text>
    <text x="156" y="140" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="${BRAND.blueDark}" letter-spacing="3.2">CYBER COMPETITION</text>
  </g>

  ${sampleBadge}
  ${watermark}

  <!-- Certificate body -->
  <rect x="520" y="222" width="560" height="4" fill="url(#brandLine)" />
  <text x="800" y="318" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="${titleFontSize}" font-weight="700" fill="${BRAND.greenDark}">${esc(data.title)}</text>
  <rect x="720" y="348" width="160" height="5" rx="2.5" fill="${BRAND.blue}" />

  <text x="800" y="432" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="24" fill="${BRAND.muted}" letter-spacing="1.4">This is to certify that</text>
  <text x="800" y="508" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="68" font-weight="700" fill="${BRAND.ink}">${esc(data.participantName)}</text>
  <text x="800" y="562" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="29" fill="${BRAND.muted}">${esc(data.university)}</text>
  <rect x="650" y="588" width="300" height="2" fill="${BRAND.line}" />
  ${wordingSvg}

  <text x="800" y="${eventOffset}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700" fill="${BRAND.greenDark}">${esc(data.eventName)}</text>
  <text x="800" y="${eventOffset + 44}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="23" fill="${BRAND.muted}">${esc(data.eventDate)} · ${esc(data.category)}</text>

  <!-- Footer -->
  <line x1="108" y1="892" x2="420" y2="892" stroke="${BRAND.line}" stroke-width="2" />
  <text x="108" y="926" font-family="Arial, Helvetica, sans-serif" font-size="19" fill="${BRAND.muted}">Certificate reference</text>
  <text x="108" y="956" font-family="'Courier New', monospace" font-size="22" font-weight="700" fill="${BRAND.ink}">${esc(data.reference ?? "SAMPLE-DEMO-0000")}</text>
  ${
    data.issuedAt
      ? `<text x="108" y="988" font-family="Arial, Helvetica, sans-serif" font-size="18" fill="${BRAND.muted}">Issued ${esc(data.issuedAt)}</text>`
      : sample
        ? `<text x="108" y="988" font-family="Arial, Helvetica, sans-serif" font-size="18" fill="#b91c1c">Fictional sample only — not valid for official use</text>`
        : ""
  }
  ${designationSvg}

  <rect x="48" y="1040" width="1504" height="43" fill="${BRAND.ink}" opacity="0.92" />
  <text x="800" y="1068" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-size="17" fill="#ffffff" letter-spacing="1.2">KIUT DIGITAL CLUB · CYBER COMPETITION · OFFICIAL CREDENTIAL${sample ? " · SAMPLE PREVIEW" : ""}</text>
</svg>`;
}

export function officialCertificateToView(cert: OfficialCertificate): CertificateViewData {
  let issued = cert.issued_at;
  try {
    issued = new Date(cert.issued_at).toLocaleDateString(undefined, {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  } catch {
    issued = cert.issued_at;
  }
  return {
    mode: "OFFICIAL",
    title: cert.title,
    participantName: cert.participant_name,
    university: cert.university,
    eventName: cert.event_name,
    eventDate: cert.event_date,
    category: cert.category_label,
    wording: cert.wording,
    reference: cert.reference,
    issuedAt: issued,
    designations: cert.designations,
  };
}

function loadSvgImage(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The certificate artwork could not be rendered."));
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

export async function renderCertificateCanvas(data: CertificateViewData, scale = 1.5): Promise<HTMLCanvasElement> {
  const image = await loadSvgImage(buildCertificateSvg(data));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(1600 * scale);
  canvas.height = Math.round(1131 * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available in this browser.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The PNG certificate could not be created."));
    }, "image/png");
  });
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",", 2)[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function buildCertificatePdf(canvas: HTMLCanvasElement, title = "Certificate"): Blob {
  // Landscape A4 page (842 x 595 pt). The artwork keeps its A4-landscape proportions.
  const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.95));
  const pageWidth = 842;
  const pageHeight = 595;
  const imageWidth = canvas.width;
  const imageHeight = canvas.height;
  const content = `q ${pageWidth} 0 0 ${pageHeight} 0 0 cm /Im0 Do Q\n`;
  const encoder = new TextEncoder();
  const contentBytes = encoder.encode(content);

  const chunks: Uint8Array[] = [];
  let offset = 0;
  const offsets: Record<number, number> = {};
  const push = (value: string | Uint8Array) => {
    const bytes = typeof value === "string" ? encoder.encode(value) : value;
    chunks.push(bytes);
    offset += bytes.length;
  };
  const startObject = (id: number, body: string) => {
    offsets[id] = offset;
    push(`${id} 0 obj\n${body}\n`);
  };

  push("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  startObject(1, "<< /Type /Catalog /Pages 2 0 R >>");
  startObject(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  startObject(
    3,
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );
  offsets[4] = offset;
  push(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`,
  );
  push(jpegBytes);
  push("\nendstream\nendobj\n");
  startObject(
    5,
    `<< /Length ${contentBytes.length} >>\nstream\n${content}endstream`,
  );
  startObject(
    6,
    `<< /Title (${title.replace(/[()\\]/g, "")}) /Producer (KIUT Cyber CTF) >>`,
  );

  const xrefOffset = offset;
  let xref = `xref\n0 7\n0000000000 65535 f \n`;
  for (let id = 1; id <= 6; id += 1) {
    xref += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  }
  push(xref);
  push(`trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const total = chunks.reduce((sum, part) => sum + part.length, 0);
  const merged = new Uint8Array(total);
  let cursor = 0;
  for (const part of chunks) {
    merged.set(part, cursor);
    cursor += part.length;
  }
  return new Blob([merged.buffer as ArrayBuffer], { type: "application/pdf" });
}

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

export async function downloadCertificatePng(data: CertificateViewData, filename: string) {
  const canvas = await renderCertificateCanvas(data);
  triggerDownload(await canvasToPngBlob(canvas), filename);
}

export async function downloadCertificatePdf(data: CertificateViewData, filename: string) {
  const canvas = await renderCertificateCanvas(data);
  triggerDownload(buildCertificatePdf(canvas, data.title), filename);
}
