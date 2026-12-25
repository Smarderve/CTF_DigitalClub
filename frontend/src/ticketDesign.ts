import type { TicketItem } from "./api/types";
import { triggerDownload } from "./certificateDesign";

const W = 760;
const H = 1180;
const COLOR = {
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

function wrapText(text: string, maxChars: number): string[] {
  const words = (text || "").split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length > 0 ? lines : [""];
}

function initials(name: string): string {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "A";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

function loadBlobImage(blob: Blob): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

async function loadAvatar(ticket: TicketItem): Promise<HTMLImageElement | null> {
  if (!ticket.avatar_url) return null;
  try {
    const response = await fetch(ticket.avatar_url, { credentials: "include" });
    if (!response.ok) return null;
    return await loadBlobImage(await response.blob());
  } catch {
    return null;
  }
}

function drawLabelValue(
  context: CanvasRenderingContext2D,
  label: string,
  value: string,
  y: number,
  options: { mono?: boolean; maxChars?: number } = {},
) {
  context.fillStyle = COLOR.muted;
  context.font = "600 11px Arial, Helvetica, sans-serif";
  context.textAlign = "left";
  context.fillText(label.toUpperCase(), 82, y);
  context.fillStyle = COLOR.ink;
  context.font = options.mono
    ? "700 18px 'Courier New', monospace"
    : "600 18px Arial, Helvetica, sans-serif";
  const lines = wrapText(value || "—", options.maxChars ?? 48).slice(0, 2);
  lines.forEach((line, index) => {
    context.fillText(line, 82, y + 22 + index * 21);
  });
}

export async function renderTicketCanvas(
  ticket: TicketItem,
  qrBlob: Blob,
  avatarImage: HTMLImageElement | null,
): Promise<HTMLCanvasElement> {
  const qrImage = await loadBlobImage(qrBlob);
  const scale = 1.5;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas is not available in this browser.");
  context.scale(scale, scale);

  context.fillStyle = COLOR.paper;
  context.fillRect(0, 0, W, H);

  // Outer frame and header band.
  context.strokeStyle = COLOR.greenDark;
  context.lineWidth = 7;
  context.strokeRect(22, 22, W - 44, H - 44);
  context.strokeStyle = COLOR.blue;
  context.lineWidth = 1.6;
  context.strokeRect(38, 38, W - 76, H - 76);

  const gradient = context.createLinearGradient(38, 38, W - 38, 190);
  gradient.addColorStop(0, COLOR.greenDark);
  gradient.addColorStop(1, COLOR.green);
  context.fillStyle = gradient;
  context.fillRect(38, 38, W - 76, 150);

  context.fillStyle = "#ffffff";
  context.textAlign = "left";
  context.font = "800 24px Arial, Helvetica, sans-serif";
  context.fillText("KIUT DIGITAL CLUB", 70, 92);
  context.font = "600 12px Arial, Helvetica, sans-serif";
  context.fillStyle = "rgba(255,255,255,0.86)";
  context.fillText("CYBER COMPETITION · PARTICIPANT TICKET", 70, 118);
  context.textAlign = "right";
  context.font = "700 13px Arial, Helvetica, sans-serif";
  context.fillStyle = "#ffffff";
  context.fillText(ticket.reference, W - 68, 92);
  const statusLabel = ticket.status === "ACTIVE" ? "ACTIVE" : ticket.status.replace(/_/g, " ");
  context.font = "700 11px Arial, Helvetica, sans-serif";
  context.fillStyle = "rgba(255,255,255,0.9)";
  context.fillText(statusLabel, W - 68, 118);

  // Event name.
  context.textAlign = "center";
  context.fillStyle = COLOR.greenDark;
  const eventLines = wrapText(ticket.event.name, 38).slice(0, 2);
  context.font = "700 28px Georgia, 'Times New Roman', serif";
  eventLines.forEach((line, index) => {
    context.fillText(line, W / 2, 246 + index * 33);
  });
  const afterEvent = 246 + (eventLines.length - 1) * 33 + 26;
  context.strokeStyle = COLOR.blue;
  context.lineWidth = 3;
  context.beginPath();
  context.moveTo(W / 2 - 52, afterEvent);
  context.lineTo(W / 2 + 52, afterEvent);
  context.stroke();

  // Participant photo or default initials avatar.
  const avatarY = afterEvent + 112;
  const avatarRadius = 56;
  context.save();
  context.beginPath();
  context.arc(W / 2, avatarY, avatarRadius, 0, Math.PI * 2);
  context.closePath();
  context.fillStyle = COLOR.pale;
  context.fill();
  context.clip();
  if (avatarImage) {
    const size = Math.min(avatarImage.width, avatarImage.height);
    const sx = (avatarImage.width - size) / 2;
    const sy = (avatarImage.height - size) / 2;
    context.drawImage(
      avatarImage,
      sx,
      sy,
      size,
      size,
      W / 2 - avatarRadius,
      avatarY - avatarRadius,
      avatarRadius * 2,
      avatarRadius * 2,
    );
  } else {
    context.fillStyle = COLOR.green;
    context.font = "700 38px Arial, Helvetica, sans-serif";
    context.textAlign = "center";
    context.fillText(initials(ticket.full_name || ticket.username || "Participant"), W / 2, avatarY + 13);
  }
  context.restore();
  context.strokeStyle = COLOR.green;
  context.lineWidth = 3;
  context.beginPath();
  context.arc(W / 2, avatarY, avatarRadius, 0, Math.PI * 2);
  context.stroke();

  // Name, username and category.
  context.textAlign = "center";
  context.fillStyle = COLOR.ink;
  context.font = "700 29px Georgia, 'Times New Roman', serif";
  context.fillText(ticket.full_name || ticket.username || "Participant", W / 2, avatarY + 92);
  context.fillStyle = COLOR.muted;
  context.font = "600 16px Arial, Helvetica, sans-serif";
  context.fillText(`@${ticket.username ?? "participant"} · ${ticket.participation_category ?? "Participant"}`, W / 2, avatarY + 119);

  // Dashed divider.
  const dividerY = avatarY + 151;
  context.strokeStyle = COLOR.line;
  context.lineWidth = 2;
  context.setLineDash([6, 6]);
  context.beginPath();
  context.moveTo(72, dividerY);
  context.lineTo(W - 72, dividerY);
  context.stroke();
  context.setLineDash([]);

  // Participant details.
  const baseY = dividerY + 34;
  drawLabelValue(context, "University", ticket.university_name || ticket.university || "—", baseY, { maxChars: 46 });
  drawLabelValue(context, "Email", ticket.email || "—", baseY + 64, { maxChars: 45 });
  drawLabelValue(context, "Phone number", ticket.phone_number || "—", baseY + 128);
  drawLabelValue(context, "Ticket reference", ticket.reference, baseY + 192, { mono: true });

  // QR code.
  const qrSize = 196;
  const qrX = (W - qrSize) / 2;
  const qrY = baseY + 250;
  context.fillStyle = "#ffffff";
  context.strokeStyle = COLOR.line;
  context.lineWidth = 1.5;
  roundedRect(context, qrX - 10, qrY - 10, qrSize + 20, qrSize + 20, 10);
  context.fill();
  context.stroke();
  if (qrImage) {
    context.imageSmoothingEnabled = false;
    context.drawImage(qrImage, qrX, qrY, qrSize, qrSize);
    context.imageSmoothingEnabled = true;
  }

  // Footer.
  context.fillStyle = COLOR.ink;
  context.fillRect(38, H - 66, W - 76, 4);
  context.fillStyle = COLOR.muted;
  context.textAlign = "center";
  context.font = "600 11px Arial, Helvetica, sans-serif";
  context.fillText(
    "KIUT DIGITAL CLUB · CYBER COMPETITION · SCAN AT CHECK-IN",
    W / 2,
    H - 42,
  );

  return canvas;
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",", 2)[1] ?? "";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

export function buildTicketPdf(canvas: HTMLCanvasElement, title = "Participant Ticket"): Blob {
  // Portrait A4 page in points (595 x 842).
  const jpegBytes = dataUrlToBytes(canvas.toDataURL("image/jpeg", 0.95));
  const pageWidth = 595;
  const pageHeight = 842;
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
  startObject(5, `<< /Length ${contentBytes.length} >>\nstream\n${content}endstream`);
  startObject(6, `<< /Title (${title.replace(/[()\\]/g, "")}) /Producer (KIUT Cyber CTF) >>`);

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

export async function downloadTicketPdf(
  ticket: TicketItem,
  qrBlob: Blob,
  filename: string,
): Promise<void> {
  const avatarImage = await loadAvatar(ticket);
  const canvas = await renderTicketCanvas(ticket, qrBlob, avatarImage);
  triggerDownload(buildTicketPdf(canvas, `${ticket.event.name} — ${ticket.reference}`), filename);
}


export async function downloadTicketPng(
  ticket: TicketItem,
  qrBlob: Blob,
  filename: string,
): Promise<void> {
  const avatarImage = await loadAvatar(ticket);
  const canvas = await renderTicketCanvas(ticket, qrBlob, avatarImage);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Ticket PNG could not be rendered.");
  triggerDownload(blob, filename);
}
