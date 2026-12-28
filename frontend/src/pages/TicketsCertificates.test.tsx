import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getMyTickets: vi.fn(),
  downloadTicketQr: vi.fn(),
  getMyCertificates: vi.fn(),
  getMyAnnouncements: vi.fn(),
  checkIn: vi.fn(),
  lookupCheckIn: vi.fn(),
  manualCheckIn: vi.fn(),
  triggerDownload: vi.fn(),
  certificatePdfUrl: vi.fn((id: number, download = false) => `/api/v1/certificates/${id}/pdf/${download ? "?download=1" : ""}`),
  certificateSamplePdfUrl: vi.fn(
    (certificateType: string, position: number | null = null, download = false) => {
      const query = new URLSearchParams();
      if (certificateType === "WINNER") query.set("position", String(position ?? 1));
      if (download) query.set("download", "1");
      const suffix = query.toString() ? `?${query.toString()}` : "";
      return `/api/v1/certificates/sample/${certificateType}/pdf/${suffix}`;
    },
  ),
  downloadCertificatePdf: vi.fn(async (_id: number) => ({
    blob: new Blob(["pdf"], { type: "application/pdf" }),
    filename: "kiut-certificate.pdf",
  })),
  getCertificateVerification: vi.fn(),
  downloadTicketPng: vi.fn(async () => {}),
  downloadTicketPdf: vi.fn(async () => {}),
}));

const authState = vi.hoisted(() => ({ session: null as null | Record<string, unknown> }));

vi.mock("../api/client", () => {
  class ApiError extends Error {
    status: number;
    code: string;
    details: Record<string, unknown>;
    constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.code = code;
      this.details = details;
    }
  }
  return { ApiError, api: mocks, fieldErrors: () => ({}) };
});

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ session: authState.session, logout: vi.fn(async () => {}) }),
}));

vi.mock("../certificateDesign", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../certificateDesign")>();
  return {
    ...actual,
    triggerDownload: mocks.triggerDownload,
  };
});

vi.mock("../ticketDesign", () => ({
  downloadTicketPng: mocks.downloadTicketPng,
  downloadTicketPdf: mocks.downloadTicketPdf,
}));

import AppShell from "../components/AppShell";
import TicketPage from "./TicketPage";
import CertificatesPage from "./CertificatesPage";
import CheckinPage from "./CheckinPage";
import { ApiError } from "../api/client";

const participantSession = {
  user: {
    id: 2,
    username: "amina",
    email: "amina@example.ac.tz",
    full_name: "Amina Hassan",
    display_name: "amina",
    account_category: "COMPETITOR",
  },
  is_administrator: false,
  permissions: [],
  university: null,
};

const adminSession = {
  ...participantSession,
  user: { ...participantSession.user, id: 9, username: "scanner", account_category: "ADMINISTRATOR" },
  is_administrator: true,
  permissions: ["checkin.perform", "checkin.lookup"],
};

function renderWithRouter(element: React.ReactNode) {
  return render(<MemoryRouter>{element}</MemoryRouter>);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  authState.session = participantSession;
});

describe("participant sidebar and notification entry point", () => {
  it("shows exactly the approved sidebar items and keeps the header notification icon", () => {
    authState.session = participantSession;
    renderWithRouter(<AppShell><div>Content</div></AppShell>);

    const nav = screen.getByRole("navigation", { name: "Dashboard navigation" });
    const sidebar = document.getElementById("sidebar-navigation") as HTMLElement;
    const labels = Array.from(sidebar.querySelectorAll(".ctf-nav-item")).map((link) => link.textContent?.trim());
    expect(labels).toEqual([
      "Home",
      "Challenges",
      "Leaderboard",
      "Tickets",
      "Certificates",
    ]);
    expect(within(nav).queryByRole("link", { name: /Notifications/ })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("link", { name: "Settings" })).not.toBeInTheDocument();
    const settingsBlock = sidebar.querySelector(".ctf-rail-bottom") as HTMLElement;
    expect(settingsBlock).not.toBeNull();
    expect(within(settingsBlock).getByRole("link", { name: "Settings" })).toHaveAttribute("href", "/settings");
    const bell = screen.getByRole("link", { name: "Notifications" });
    expect(bell).toHaveAttribute("href", "/notifications");
    expect(screen.getByRole("link", { name: "Tickets" })).toHaveAttribute("href", "/tickets");
    expect(screen.getByRole("link", { name: "Certificates" })).toHaveAttribute("href", "/certificates");
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeInTheDocument();
  });
});

describe("TicketPage", () => {
  it("shows the real digital ticket without an email verification gate", async () => {
    authState.session = participantSession;
    mocks.getMyTickets.mockResolvedValue({
      results: [
        {
          id: 13,
          reference: "TKT-UNV1",
          event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
          status: "ACTIVE",
          issued_at: "2026-12-21T09:00:00Z",
          revoked_at: null,
          checked_in_at: null,
          replacement_of_id: null,
          qr_svg: "<svg viewBox='0 0 10 10'></svg>",
          qr_png_url: "/api/v1/tickets/13/qr.png",
          full_name: "Amina Hassan",
          username: "amina",
          email: "amina@example.ac.tz",
          phone_number: "+255712345678",
          university: "KIUT",
          university_name: "Kampala International University in Tanzania",
          participation_category: "Competitor",
          avatar_url: null,
        },
      ],
      count: 1,
      eligibility: { account_created: true, email_verified: false, ticket_eligible: true },
      message: "",
    });

    renderWithRouter(<TicketPage />);
    expect(await screen.findByRole("heading", { name: "KIUT Cyber CTF 2026" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Email verification required" })).not.toBeInTheDocument();
    expect(screen.getByText("Amina Hassan")).toBeInTheDocument();
    expect(screen.getByText("@amina · Competitor")).toBeInTheDocument();
    expect(screen.getByText("amina@example.ac.tz")).toBeInTheDocument();
    expect(screen.getByText("+255712345678")).toBeInTheDocument();
    expect(screen.getByText("Kampala International University in Tanzania")).toBeInTheDocument();
    expect(screen.getByText("TKT-UNV1")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Unique competition ticket QR code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download ticket PNG" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download ticket PDF" })).toBeInTheDocument();
  });

  it("shows the competition name, QR image and working download for a verified participant", async () => {
    authState.session = participantSession;
    mocks.getMyTickets.mockResolvedValue({
      results: [
        {
          id: 12,
          reference: "TKT-ABCD",
          event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
          status: "ACTIVE",
          issued_at: "2026-12-21T09:00:00Z",
          revoked_at: null,
          checked_in_at: null,
          replacement_of_id: null,
          qr_svg: "<svg viewBox='0 0 10 10'></svg>",
          qr_png_url: "/api/v1/tickets/12/qr.png",
        },
      ],
      count: 1,
      eligibility: { account_created: true, email_verified: true, ticket_eligible: true },
    });
    mocks.downloadTicketQr.mockResolvedValue({
      blob: new Blob(["png"], { type: "image/png" }),
      filename: "ticket-TKT-ABCD-qr.png",
    });

    renderWithRouter(<TicketPage />);
    expect(await screen.findByRole("heading", { name: "KIUT Cyber CTF 2026" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Unique competition ticket QR code" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Download ticket PNG" }));
    await waitFor(() => expect(mocks.downloadTicketQr).toHaveBeenCalledWith(12));
    await waitFor(() =>
      expect(mocks.downloadTicketPng).toHaveBeenCalledWith(
        expect.objectContaining({ id: 12, reference: "TKT-ABCD" }),
        expect.any(Blob),
        "ticket-TKT-ABCD.png",
      ),
    );
  });
});

const participationCertificate = {
  id: 5,
  reference: "KIUTCTF-1234ABCD",
  mode: "OFFICIAL",
  status: "ISSUED",
  certificate_type: "COMPETITOR_PARTICIPATION",
  certificate_type_label: "Certificate of Participation",
  title: "Certificate of Participation",
  category: "COMPETITOR",
  category_label: "Competitor",
  position: null,
  position_label: null,
  participant_name: "Amina Hassan",
  university: "Kampala International University in Tanzania",
  university_short_name: "KIUT",
  event_name: "KIUT Cyber CTF 2026",
  event_date: "21 December 2026",
  wording:
    "In recognition of participation in KIUT Cyber CTF 2026, an inter-university cybersecurity competition organized by KIUT Digital Club.",
  issued_at: "2026-12-21T10:00:00Z",
  signatories: [
    { name: "", role: "Authorised Signatory" },
    { name: "", role: "Event Coordinator" },
  ],
  designations: ["Authorised Signatory", "Event Coordinator"],
  verification_url: "http://127.0.0.1:5173/verify/certificate/KIUTCTF-1234ABCD",
  pdf_url: "/api/v1/certificates/5/pdf/",
};

const winnerCertificate = {
  ...participationCertificate,
  id: 6,
  reference: "KIUTCTF-WINNER01",
  certificate_type: "WINNER",
  certificate_type_label: "Certificate of Achievement",
  title: "Certificate of Achievement",
  category_label: "First Place",
  position: 1,
  position_label: "First Place",
  wording:
    "For achieving FIRST PLACE in KIUT Cyber CTF 2026, in recognition of outstanding technical performance.",
  verification_url: "http://127.0.0.1:5173/verify/certificate/KIUTCTF-WINNER01",
  pdf_url: "/api/v1/certificates/6/pdf/",
};

const guestCertificate = {
  ...participationCertificate,
  id: 7,
  reference: "KIUTCTF-GUEST01",
  certificate_type: "GUEST_ATTENDANCE",
  certificate_type_label: "Certificate of Appreciation",
  title: "Certificate of Appreciation",
  category: "GUEST",
  category_label: "Guest Attendee",
  wording:
    "In recognition of your presence as a guest at KIUT Cyber CTF 2026, and your support in promoting cybersecurity awareness.",
  verification_url: "http://127.0.0.1:5173/verify/certificate/KIUTCTF-GUEST01",
  pdf_url: "/api/v1/certificates/7/pdf/",
};

describe("CertificatesPage", () => {
  it("renders sample PDF previews and downloads for all types and winner positions", async () => {
    authState.session = participantSession;
    mocks.getMyCertificates.mockResolvedValue({
      official: {
        available: false,
        reason: "Official certificates become available after the competition is completed.",
        certificates: [],
      },
    });

    renderWithRouter(<CertificatesPage />);
    expect(await screen.findByRole("heading", { name: "Certificates" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Sample preview" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/SAMPLE \/ DEMONSTRATION only/)).toBeInTheDocument();
    const preview = screen.getByTitle("Certificate of Participation sample preview");
    expect(preview.tagName).toBe("IFRAME");
    expect(preview).toHaveAttribute("src", "/api/v1/certificates/sample/COMPETITOR_PARTICIPATION/pdf/");
    expect(screen.getByRole("link", { name: "Download sample PDF" })).toHaveAttribute(
      "href",
      "/api/v1/certificates/sample/COMPETITOR_PARTICIPATION/pdf/?download=1",
    );

    fireEvent.click(screen.getByRole("button", { name: "Guest appreciation" }));
    expect(screen.getByTitle("Certificate of Appreciation sample preview")).toHaveAttribute(
      "src",
      "/api/v1/certificates/sample/GUEST_ATTENDANCE/pdf/",
    );
    expect(screen.getByRole("link", { name: "Download sample PDF" })).toHaveAttribute(
      "href",
      "/api/v1/certificates/sample/GUEST_ATTENDANCE/pdf/?download=1",
    );

    fireEvent.click(screen.getByRole("button", { name: "Achievement" }));
    expect(screen.getByTitle("Certificate of Achievement sample preview")).toHaveAttribute(
      "src",
      "/api/v1/certificates/sample/WINNER/pdf/?position=1",
    );
    expect(screen.getByRole("link", { name: "Download sample PDF" })).toHaveAttribute(
      "href",
      "/api/v1/certificates/sample/WINNER/pdf/?position=1&download=1",
    );
    fireEvent.click(screen.getByRole("button", { name: "Second Place" }));
    expect(screen.getByTitle("Certificate of Achievement sample preview")).toHaveAttribute(
      "src",
      "/api/v1/certificates/sample/WINNER/pdf/?position=2",
    );
    fireEvent.click(screen.getByRole("button", { name: "Third Place" }));
    expect(screen.getByTitle("Certificate of Achievement sample preview")).toHaveAttribute(
      "src",
      "/api/v1/certificates/sample/WINNER/pdf/?position=3",
    );
    fireEvent.click(screen.getByRole("button", { name: "First Place" }));
    expect(screen.getByTitle("Certificate of Achievement sample preview")).toHaveAttribute(
      "src",
      "/api/v1/certificates/sample/WINNER/pdf/?position=1",
    );
  });

  it("shows official certificates as unavailable before backend eligibility", async () => {
    authState.session = participantSession;
    mocks.getMyCertificates.mockResolvedValue({
      official: {
        available: false,
        reason: "Official certificates become available after the competition is completed and final results are authorized.",
        certificates: [],
      },
    });

    renderWithRouter(<CertificatesPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Official certificates" }));
    expect(await screen.findByRole("heading", { name: "Official certificates not yet available" })).toBeInTheDocument();
    expect(screen.queryByText(/after the competition is completed/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download PDF" })).not.toBeInTheDocument();
  });

  it("uses backend-issued official data for the PDF preview and download", async () => {
    authState.session = participantSession;
    mocks.getMyCertificates.mockResolvedValue({
      official: { available: true, reason: "", certificates: [participationCertificate] },
    });
    mocks.downloadCertificatePdf.mockResolvedValue({
      blob: new Blob(["pdf"], { type: "application/pdf" }),
      filename: "kiut-certificate-KIUTCTF-1234ABCD.pdf",
    });

    renderWithRouter(<CertificatesPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Official certificates" }));
    const preview = await screen.findByTitle("Certificate of Participation for Amina Hassan");
    expect(preview.tagName).toBe("IFRAME");
    expect(preview).toHaveAttribute("src", "/api/v1/certificates/5/pdf/");
    expect(screen.getByText("KIUTCTF-1234ABCD")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open public verification page" })).toHaveAttribute(
      "href",
      "http://127.0.0.1:5173/verify/certificate/KIUTCTF-1234ABCD",
    );
    expect(screen.queryByRole("button", { name: "Download PNG" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.downloadCertificatePdf).toHaveBeenCalledWith(5));
    await waitFor(() =>
      expect(mocks.triggerDownload).toHaveBeenCalledWith(
        expect.any(Blob),
        "kiut-certificate-KIUTCTF-1234ABCD.pdf",
      ),
    );
  });

  it("shows a winner two separate certificate PDFs and downloads the selected one", async () => {
    authState.session = participantSession;
    mocks.getMyCertificates.mockResolvedValue({
      official: { available: true, reason: "", certificates: [participationCertificate, winnerCertificate] },
    });
    mocks.downloadCertificatePdf.mockImplementation(async (id: number) => ({
      blob: new Blob(["pdf"], { type: "application/pdf" }),
      filename: `kiut-certificate-${id}.pdf`,
    }));

    const { container } = renderWithRouter(<CertificatesPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Official certificates" }));

    await waitFor(() => expect(container.querySelectorAll(".ctf-cert-item")).toHaveLength(2));
    expect(screen.getByRole("heading", { name: "Certificate of Participation" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Certificate of Achievement" })).toBeInTheDocument();
    expect(screen.getAllByTitle(/for Amina Hassan/)).toHaveLength(2);
    expect(screen.getByTitle("Certificate of Participation for Amina Hassan")).toHaveAttribute(
      "src",
      "/api/v1/certificates/5/pdf/",
    );
    expect(screen.getByTitle("Certificate of Achievement for Amina Hassan")).toHaveAttribute(
      "src",
      "/api/v1/certificates/6/pdf/",
    );
    expect(screen.getByText("First Place", { selector: ".ctf-cert-position" })).toBeInTheDocument();

    const winnerCard = container.querySelector('[data-certificate-type="WINNER"]') as HTMLElement;
    const participationCard = container.querySelector(
      '[data-certificate-type="COMPETITOR_PARTICIPATION"]',
    ) as HTMLElement;
    expect(winnerCard).toBeTruthy();
    expect(participationCard).toBeTruthy();
    expect(within(winnerCard).getByText("KIUTCTF-WINNER01")).toBeInTheDocument();
    expect(within(participationCard).getByText("KIUTCTF-1234ABCD")).toBeInTheDocument();

    fireEvent.click(within(winnerCard).getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.downloadCertificatePdf).toHaveBeenCalledWith(6));
    await waitFor(() =>
      expect(mocks.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), "kiut-certificate-6.pdf"),
    );
    fireEvent.click(within(participationCard).getByRole("button", { name: "Download PDF" }));
    await waitFor(() => expect(mocks.downloadCertificatePdf).toHaveBeenCalledWith(5));
    await waitFor(() =>
      expect(mocks.triggerDownload).toHaveBeenCalledWith(expect.any(Blob), "kiut-certificate-5.pdf"),
    );
  });

  it("shows an attending guest one guest appreciation certificate only", async () => {
    authState.session = participantSession;
    mocks.getMyCertificates.mockResolvedValue({
      official: { available: true, reason: "", certificates: [guestCertificate] },
    });

    const { container } = renderWithRouter(<CertificatesPage />);
    fireEvent.click(await screen.findByRole("tab", { name: "Official certificates" }));
    await waitFor(() => expect(container.querySelectorAll(".ctf-cert-item")).toHaveLength(1));
    expect(screen.getByRole("heading", { name: "Certificate of Appreciation" })).toBeInTheDocument();
    expect(screen.getByTitle("Certificate of Appreciation for Amina Hassan")).toHaveAttribute(
      "src",
      "/api/v1/certificates/7/pdf/",
    );
    expect(screen.getByText("KIUTCTF-GUEST01")).toBeInTheDocument();
    expect(screen.queryByText(/Winner/)).not.toBeInTheDocument();
    expect(container.querySelector('[data-certificate-type="WINNER"]')).toBeNull();
  });
});

describe("CheckinPage scanner", () => {
  it("refuses unauthorised accounts", () => {
    authState.session = participantSession;
    renderWithRouter(<CheckinPage />);
    expect(screen.getByRole("heading", { name: "Access denied" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Open camera scanner" })).not.toBeInTheDocument();
  });

  it("shows full authorised participant details for a valid scan", async () => {
    authState.session = adminSession;
    mocks.checkIn.mockResolvedValue({
      result: "VALID",
      message: "Check-in successful.",
      check_in_id: 31,
      ticket: {
        id: 8,
        reference: "TKT-VALID1",
        event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
        status: "CHECKED_IN",
        issued_at: "2026-12-21T09:00:00Z",
        revoked_at: null,
        checked_in_at: "2026-12-21T10:15:00Z",
        replacement_of_id: null,
        full_name: "Amina Hassan",
        username: "amina",
        email: "amina@example.ac.tz",
        university: "KIUT",
        university_name: "Kampala International University in Tanzania",
        participation_category: "Competitor",
        ticket_status: "Checked in",
        check_in_status: "Checked in",
      },
    });

    renderWithRouter(<CheckinPage />);
    fireEvent.change(screen.getByLabelText("Ticket validation code"), { target: { value: "opaque-ticket-credential" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and check in" }));
    expect(await screen.findByRole("heading", { name: "Valid ticket — checked in" })).toBeInTheDocument();
    expect(mocks.checkIn).toHaveBeenCalledWith("opaque-ticket-credential");
    const resultPanel = screen.getByRole("region", { name: "Ticket verification result" });
    expect(within(resultPanel).getByText("Amina Hassan")).toBeInTheDocument();
    expect(within(resultPanel).getByText("amina")).toBeInTheDocument();
    expect(within(resultPanel).getByText("amina@example.ac.tz")).toBeInTheDocument();
    expect(within(resultPanel).getByText("Kampala International University in Tanzania")).toBeInTheDocument();
    expect(within(resultPanel).getByText("Competitor")).toBeInTheDocument();
    expect(within(resultPanel).getByText(/Checked in · TKT-VALID1/)).toBeInTheDocument();
    expect(within(resultPanel).getAllByText(/Checked in/).length).toBeGreaterThan(1);
  });

  it("displays invalid credential and repeated check-in results clearly", async () => {
    authState.session = adminSession;
    mocks.checkIn
      .mockRejectedValueOnce(new ApiError(400, "INVALID_CREDENTIAL", "Invalid ticket credential."))
      .mockRejectedValueOnce(
        new ApiError(409, "ALREADY_CHECKED_IN", "This ticket has already been checked in.", {
          result: "ALREADY_CHECKED_IN",
          checked_in_at: "2026-12-21T10:15:00Z",
          ticket: {
            id: 8,
            reference: "TKT-VALID1",
            event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
            status: "CHECKED_IN",
            issued_at: "2026-12-21T09:00:00Z",
            revoked_at: null,
            checked_in_at: "2026-12-21T10:15:00Z",
            replacement_of_id: null,
            full_name: "Amina Hassan",
            username: "amina",
            email: "amina@example.ac.tz",
            university: "KIUT",
            participation_category: "Competitor",
            check_in_status: "Checked in",
          },
        }),
      );

    renderWithRouter(<CheckinPage />);
    const input = screen.getByLabelText("Ticket validation code");
    fireEvent.change(input, { target: { value: "bad-code" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and check in" }));
    expect(await screen.findByRole("heading", { name: "Invalid QR credential" })).toBeInTheDocument();

    fireEvent.change(input, { target: { value: "valid-but-used" } });
    fireEvent.click(screen.getByRole("button", { name: "Verify and check in" }));
    expect(await screen.findByRole("heading", { name: "Already checked in" })).toBeInTheDocument();
    expect(screen.getByText("Amina Hassan")).toBeInTheDocument();
  });

  it("offers manual lookup fallback when camera scanning is unavailable", async () => {
    authState.session = adminSession;
    mocks.lookupCheckIn.mockResolvedValue({
      results: [
        {
          id: 8,
          reference: "TKT-VALID1",
          event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
          status: "ACTIVE",
          issued_at: "2026-12-21T09:00:00Z",
          revoked_at: null,
          checked_in_at: null,
          replacement_of_id: null,
          full_name: "Amina Hassan",
          username: "amina",
          email: "amina@example.ac.tz",
          university: "KIUT",
          participation_category: "Competitor",
          check_in_status: "Not checked in",
        },
      ],
    });
    mocks.manualCheckIn.mockResolvedValue({
      result: "VALID",
      message: "Check-in successful.",
      ticket: {
        id: 8,
        reference: "TKT-VALID1",
        event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
        status: "CHECKED_IN",
        issued_at: "2026-12-21T09:00:00Z",
        revoked_at: null,
        checked_in_at: "2026-12-21T10:15:00Z",
        replacement_of_id: null,
        full_name: "Amina Hassan",
        username: "amina",
        email: "amina@example.ac.tz",
        university: "KIUT",
        participation_category: "Competitor",
        check_in_status: "Checked in",
      },
    });

    renderWithRouter(<CheckinPage />);
    expect(screen.getByRole("button", { name: "Open camera scanner" })).toBeInTheDocument();
    expect(screen.getByText("Manual credential entry")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Ticket reference, username/), { target: { value: "amina" } });
    fireEvent.click(screen.getByRole("button", { name: "Search tickets" }));
    expect(await screen.findByText("Amina Hassan")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check in" }));
    expect(await screen.findByRole("heading", { name: "Valid ticket — checked in" })).toBeInTheDocument();
    expect(mocks.manualCheckIn).toHaveBeenCalledWith(8);
  });
});
