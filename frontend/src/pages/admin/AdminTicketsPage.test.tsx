import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getTicketStats: vi.fn(),
  getAdminCheckIns: vi.fn(),
  getAdminCheckIn: vi.fn(),
  getUniversities: vi.fn(),
  lookupCheckIn: vi.fn(),
  checkIn: vi.fn(),
  manualCheckIn: vi.fn(),
  getAdminTickets: vi.fn(),
  getTicketCorrections: vi.fn(),
  reissueTicket: vi.fn(),
  requestTicketCorrection: vi.fn(),
  approveTicketCorrection: vi.fn(),
}));

const authState = vi.hoisted(() => ({
  session: {
    user: { id: 9, username: "operator", full_name: "Venue Operator", account_category: "ADMINISTRATOR" },
    is_administrator: true,
    permissions: ["checkin.perform"] as string[],
  },
}));

vi.mock("../../api/client", () => {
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

vi.mock("../../auth/AuthContext", () => ({
  useAuth: () => ({ session: authState.session }),
}));

import AdminTicketsPage from "./AdminTicketsPage";
import { ApiError } from "../../api/client";

const stats = {
  issued: 10,
  verified: 3,
  unverified: 7,
  remaining: 6,
  revoked: 1,
  invalid_attempts: 2,
};

const baseTicket = {
  id: 8,
  reference: "TKT-000008",
  event: { id: 1, name: "KIUT Cyber CTF 2026", slug: "kiut-ctf" },
  status: "CHECKED_IN",
  ticket_status: "CHECKED_IN",
  issued_at: "2026-12-21T09:00:00Z",
  revoked_at: null,
  checked_in_at: "2026-12-21T10:15:00Z",
  replacement_of_id: null,
  full_name: "Amina Hassan",
  username: "amina",
  email: "amina@example.ac.tz",
  phone_number: "+255712345678",
  avatar_url: null,
  university: "KIUT",
  university_name: "Kampala International University in Tanzania",
  audience: "COMPETITOR",
  participant_type: "Challenger",
  participation_category: "Competitor",
  check_in_status: "Checked in",
  qr_svg: "<svg viewBox='0 0 10 10'><rect width='10' height='10'/></svg>",
  check_in: {
    id: 31,
    method: "QR",
    checked_in_at: "2026-12-21T10:15:00Z",
    operator_id: 9,
    operator_name: "Venue Operator",
    operator_username: "operator",
  },
};

const emptyRegistry = {
  results: [],
  count: 0,
  page: 1,
  page_size: 10,
  pages: 1,
  totals: { total: 0, active: 0, reversed: 0, today: 0 },
};

function renderPage() {
  return render(
    <MemoryRouter>
      <AdminTicketsPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  authState.session = {
    ...authState.session,
    permissions: ["checkin.perform"],
  };
  mocks.getTicketStats.mockResolvedValue(stats);
  mocks.getAdminCheckIns.mockResolvedValue(emptyRegistry);
  mocks.getUniversities.mockResolvedValue({ results: [{ id: 1, name: "Kampala International University in Tanzania", short_name: "KIUT" }] });
  mocks.lookupCheckIn.mockResolvedValue({ results: [], count: 0 });
  mocks.checkIn.mockResolvedValue({ result: "VALID", message: "Check-in successful.", ticket: baseTicket });
  mocks.manualCheckIn.mockResolvedValue({ result: "VALID", message: "Check-in successful.", ticket: baseTicket });
  mocks.getAdminTickets.mockResolvedValue({ results: [] });
  mocks.getTicketCorrections.mockResolvedValue({ results: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AdminTicketsPage ticket management", () => {
  it("shows live backend ticket statistics", async () => {
    renderPage();
    expect(await screen.findByText("Total tickets issued")).toBeInTheDocument();
    expect(screen.getByText("Invalid or rejected attempts")).toBeInTheDocument();
    expect(screen.getByText("Total tickets issued").parentElement).toHaveTextContent("10");
    expect(screen.getByText("Verified / scanned").parentElement).toHaveTextContent("3");
    expect(screen.getByText("Unverified tickets").parentElement).toHaveTextContent("7");
    expect(screen.getByText("Remaining unverified").parentElement).toHaveTextContent("6");
    expect(screen.getByText("Revoked tickets").parentElement).toHaveTextContent("1");
    expect(screen.getByText("Invalid or rejected attempts").parentElement).toHaveTextContent("2");
    expect(mocks.getTicketStats).toHaveBeenCalled();
  });

  it("verifies a ticket ID manually and shows participant details with QR", async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Manual ticket verification"), {
      target: { value: "TKT-000008" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify ticket" }));

    expect(await screen.findByRole("heading", { name: "Ticket verified successfully" })).toBeInTheDocument();
    expect(mocks.manualCheckIn).toHaveBeenCalledWith(8);
    expect(mocks.lookupCheckIn).not.toHaveBeenCalled();

    const resultPanel = screen.getByRole("region", { name: "Ticket verification result" });
    expect(within(resultPanel).getAllByText("Amina Hassan").length).toBeGreaterThan(0);
    expect(within(resultPanel).getByText("amina@example.ac.tz")).toBeInTheDocument();
    expect(within(resultPanel).getByText("+255712345678")).toBeInTheDocument();
    expect(within(resultPanel).getByText("Challenger")).toBeInTheDocument();
    expect(within(resultPanel).getAllByText("TKT-000008").length).toBeGreaterThan(0);
    expect(within(resultPanel).getAllByText("Venue Operator").length).toBeGreaterThan(0);
    expect(within(resultPanel).getByRole("img", { name: "QR code for TKT-000008" })).toBeInTheDocument();
    await waitFor(() => expect(mocks.getTicketStats.mock.calls.length).toBeGreaterThan(1));
  });

  it("sends a scanned QR credential directly to backend verification", async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText("Manual ticket verification"), {
      target: { value: "abcdefghijklmnopqrstuvwx.0123456789abcdef0123456789abcdef" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify ticket" }));
    expect(await screen.findByRole("heading", { name: "Ticket verified successfully" })).toBeInTheDocument();
    expect(mocks.checkIn).toHaveBeenCalledWith("abcdefghijklmnopqrstuvwx.0123456789abcdef0123456789abcdef");
    expect(mocks.manualCheckIn).not.toHaveBeenCalled();
  });

  it("shows previous verification details and does not record a second check-in", async () => {
    mocks.manualCheckIn.mockRejectedValue(
      new ApiError(409, "ALREADY_CHECKED_IN", "This ticket has already been checked in.", {
        result: "ALREADY_CHECKED_IN",
        ticket: baseTicket,
      }),
    );

    renderPage();
    fireEvent.change(screen.getByLabelText("Manual ticket verification"), {
      target: { value: "TKT-000008" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify ticket" }));

    expect(await screen.findByRole("heading", { name: "Already verified" })).toBeInTheDocument();
    expect(screen.getByText(/No new check-in was recorded/)).toBeInTheDocument();
    expect(screen.getAllByText(/Venue Operator/).length).toBeGreaterThan(0);
    expect(mocks.manualCheckIn).toHaveBeenCalledTimes(1);
  });

  it("rejects revoked tickets clearly", async () => {
    mocks.manualCheckIn.mockRejectedValue(
      new ApiError(409, "TICKET_REVOKED", "This ticket has been revoked.", {
        result: "REVOKED",
        ticket: { ...baseTicket, status: "REVOKED", ticket_status: "REVOKED", check_in: null, checked_in_at: null },
      }),
    );

    renderPage();
    fireEvent.change(screen.getByLabelText("Manual ticket verification"), {
      target: { value: "TKT-000008" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Verify ticket" }));

    expect(await screen.findByRole("heading", { name: "Revoked ticket" })).toBeInTheDocument();
    expect(screen.getByText("This ticket has been revoked.")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Ticket verified successfully" })).not.toBeInTheDocument();
  });

  it("filters the verified registry on the server and opens an individual record", async () => {
    const record = {
      id: 31,
      ticket_id: 8,
      ticket_reference: "TKT-000008",
      full_name: "Amina Hassan",
      username: "amina",
      email: "amina@example.ac.tz",
      phone_number: "+255712345678",
      avatar_url: null,
      university: "KIUT",
      university_name: "Kampala International University in Tanzania",
      audience: "COMPETITOR",
      participation_category: "Competitor",
      participant_type: "Challenger",
      ticket_status: "CHECKED_IN",
      check_in_status: "Checked in",
      issued_at: "2026-12-21T09:00:00Z",
      checked_in_at: "2026-12-21T10:15:00Z",
      registration_id: 4,
      method: "QR",
      operator_id: 9,
      operator_name: "Venue Operator",
      operator_username: "operator",
      notes: "",
      reversed_at: null,
      reversed_by_name: "",
      reversal_reason: "",
      active: true,
      qr_svg: baseTicket.qr_svg,
    };
    mocks.getAdminCheckIns.mockResolvedValue({
      results: [record],
      count: 12,
      page: 1,
      page_size: 10,
      pages: 2,
      totals: { total: 12, active: 12, reversed: 0, today: 1 },
    });
    mocks.getAdminCheckIn.mockResolvedValue(record);

    renderPage();
    expect(await screen.findByText("Amina Hassan")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 2 · 12 records")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("University"), { target: { value: "1" } });
    fireEvent.change(screen.getByLabelText("Participant type"), { target: { value: "COMPETITOR" } });
    fireEvent.change(screen.getByLabelText("Verified from"), { target: { value: "2026-12-21" } });
    fireEvent.change(screen.getByLabelText("Verified to"), { target: { value: "2026-12-21" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply filters" }));

    await waitFor(() =>
      expect(mocks.getAdminCheckIns).toHaveBeenLastCalledWith(
        expect.objectContaining({
          university: "1",
          audience: "COMPETITOR",
          date_from: "2026-12-21",
          date_to: "2026-12-21",
          state: "active",
          page: 1,
          page_size: 10,
        }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: "View record" }));
    await waitFor(() => expect(mocks.getAdminCheckIn).toHaveBeenCalledWith(31));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Verification record")).toBeInTheDocument();
    expect(within(dialog).getByText("Verified ticket")).toBeInTheDocument();
    expect(within(dialog).getByRole("img", { name: "QR code for TKT-000008" })).toBeInTheDocument();
    expect(within(dialog).getAllByText(/Venue Operator/).length).toBeGreaterThan(0);
  });

  it("hides ticket issuance controls without ticket.manage permission", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { name: "Ticket verified successfully" }).catch(() => null)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Reissue ticket" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Search tickets" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Scan ticket QR code" })).toBeInTheDocument();
  });
});
