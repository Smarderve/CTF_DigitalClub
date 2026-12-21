import { describe, expect, it } from "vitest";
import {
  SAMPLE_CERTIFICATE_DATA,
  buildCertificateSvg,
  officialCertificateToView,
} from "./certificateDesign";
import type { OfficialCertificate } from "./api/types";

const participationCertificate: OfficialCertificate = {
  id: 4,
  reference: "KIUTCTF-AB12CD34",
  mode: "OFFICIAL",
  status: "ISSUED",
  certificate_type: "COMPETITOR_PARTICIPATION",
  certificate_type_label: "Competitor Participation Certificate",
  title: "Competitor Participation Certificate",
  category: "COMPETITOR",
  category_label: "Competitor",
  position: null,
  position_label: null,
  participant_name: "Neema J. Mwinyi",
  university: "Kampala International University in Tanzania",
  university_short_name: "KIUT",
  event_name: "KIUT Cyber CTF 2026",
  event_date: "21 December 2026",
  wording: "for participating as a Competitor in the Capture the Flag challenges at",
  issued_at: "2026-12-21T10:00:00+00:00",
  designations: ["Authorised Signatory", "Event Coordinator"],
};

const winnerCertificate: OfficialCertificate = {
  ...participationCertificate,
  id: 5,
  reference: "KIUTCTF-CD56EF78",
  certificate_type: "WINNER",
  certificate_type_label: "Winner Certificate",
  title: "Winner Certificate",
  category_label: "1st Position",
  position: 1,
  position_label: "1st Position",
  wording: "for achieving the 1st Position in the Capture the Flag competition at",
};

describe("certificate design", () => {
  it("builds a landscape, clearly marked sample certificate with fictional details", () => {
    const svg = buildCertificateSvg(SAMPLE_CERTIFICATE_DATA);
    expect(svg).toContain('width="1600"');
    expect(svg).toContain('height="1131"');
    expect(svg).toContain('viewBox="0 0 1600 1131"');
    expect(svg).toContain("SAMPLE / DEMONSTRATION");
    expect(svg).toContain("NOT AN OFFICIAL AWARD");
    expect(svg).toContain("Amani Z. Mfano");
    expect(svg).toContain("Sample University");
    expect(svg).toContain("KIUT DIGITAL CLUB");
    expect(svg).toContain("Competitor Participation Certificate");
    expect(svg.toLowerCase()).not.toContain("winner");
  });

  it("renders the competitor participation certificate from backend fields", () => {
    const svg = buildCertificateSvg(officialCertificateToView(participationCertificate));
    expect(svg).toContain("Neema J. Mwinyi");
    expect(svg).toContain("Kampala International University in Tanzania");
    expect(svg).toContain("KIUT Cyber CTF 2026");
    expect(svg).toContain("Competitor Participation Certificate");
    expect(svg).toContain("Competitor");
    expect(svg).toContain("OFFICIAL CERTIFICATE");
    expect(svg).toContain("KIUTCTF-AB12CD34");
    expect(svg).not.toContain(">SAMPLE<");
    expect(svg).not.toContain("NOT AN OFFICIAL AWARD");
    expect(svg.toLowerCase()).not.toContain("winner");
  });

  it("renders a winner certificate with the verified position explicitly stated", () => {
    const svg = buildCertificateSvg(officialCertificateToView(winnerCertificate));
    expect(svg).toContain("Winner Certificate");
    expect(svg).toContain("1st Position");
    expect(svg).toContain("for achieving the 1st Position in the Capture the Flag");
    expect(svg).toContain("competition at");
    expect(svg).toContain("Neema J. Mwinyi");
    expect(svg).toContain("KIUT Cyber CTF 2026");
    expect(svg).toContain("OFFICIAL CERTIFICATE");
    expect(svg).not.toContain(">SAMPLE<");
  });

  it("keeps guest attendance wording distinct from competitor and winner wording", () => {
    const attendance: OfficialCertificate = {
      ...participationCertificate,
      id: 6,
      reference: "KIUTCTF-GUEST123",
      certificate_type: "GUEST_ATTENDANCE",
      certificate_type_label: "Guest Attendance Certificate",
      title: "Guest Attendance Certificate",
      category: "GUEST",
      category_label: "Guest / Attendee",
      wording: "for attending as a Guest at",
    };
    const svg = buildCertificateSvg(officialCertificateToView(attendance));
    expect(svg).toContain("Guest Attendance Certificate");
    expect(svg).toContain("Guest / Attendee");
    expect(svg).toContain("attending as a Guest");
    expect(svg).not.toContain("Capture the Flag challenges");
    expect(svg).not.toContain("Winner Certificate");
  });
});
