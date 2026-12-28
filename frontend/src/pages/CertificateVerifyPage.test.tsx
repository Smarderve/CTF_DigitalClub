import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getCertificateVerification: vi.fn(),
}));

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
  return { ApiError, api: mocks };
});

import { ApiError } from "../api/client";
import CertificateVerifyPage from "./CertificateVerifyPage";

const baseCertificate = {
  valid: true,
  sample: false,
  status: "ISSUED",
  reference: "KIUTCERT-AB12CD34",
  certificate_type: "COMPETITOR_PARTICIPATION",
  certificate_type_label: "Certificate of Participation",
  title: "Certificate of Participation",
  category: "COMPETITOR",
  category_label: "Competitor",
  position: null,
  position_label: null,
  participant_name: "Amina Hassan",
  university: "Kampala International University in Tanzania",
  event_name: "KIUT Cyber Competition",
  event_date: "21 December 2026",
  issued_at: "2026-12-21T10:00:00Z",
  revoked_at: null,
  verification_url: "https://ctf.example.ac.tz/verify/certificate/KIUTCERT-AB12CD34",
};

function renderAt(reference: string) {
  return render(
    <MemoryRouter initialEntries={[`/verify/certificate/${reference}`]}>
      <Routes>
        <Route path="/verify/certificate/:reference" element={<CertificateVerifyPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CertificateVerifyPage", () => {
  it("shows accurate public verification details for a valid certificate", async () => {
    mocks.getCertificateVerification.mockResolvedValue({
      ...baseCertificate,
      certificate_type: "WINNER",
      certificate_type_label: "Certificate of Achievement",
      title: "Certificate of Achievement",
      category_label: "First Place",
      position: 1,
      position_label: "First Place",
      wording: "For achieving FIRST PLACE in KIUT Cyber Competition.",
    });

    renderAt("KIUTCERT-AB12CD34");

    expect(await screen.findByText("Certificate verified")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Amina Hassan" })).toBeInTheDocument();
    expect(screen.getAllByText("First Place").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Certificate of Achievement").length).toBeGreaterThan(0);
    expect(screen.getAllByText("KIUT Cyber Competition").length).toBeGreaterThan(0);
    expect(screen.getAllByText("21 December 2026").length).toBeGreaterThan(0);
    expect(screen.getByText("KIUTCERT-AB12CD34")).toBeInTheDocument();
    expect(screen.getByText(/authentic KIUT Cyber Competition certificate/i)).toBeInTheDocument();
    expect(mocks.getCertificateVerification).toHaveBeenCalledWith("KIUTCERT-AB12CD34");
  });

  it("shows a clear sample notice for demonstration references", async () => {
    mocks.getCertificateVerification.mockResolvedValue({
      ...baseCertificate,
      valid: false,
      sample: true,
      status: "SAMPLE",
      reference: "SAMPLE-DEMO-0000",
      title: "Certificate Sample Preview",
      category_label: "Sample Participant",
      participant_name: "Amani Z. Mfano (Sample Participant)",
      university: "Sample University — Demonstration Only",
      event_name: "KIUT Cyber Competition — Sample Preview",
      event_date: "Sample only",
      issued_at: null,
    });

    renderAt("SAMPLE-DEMO-0000");

    expect(await screen.findByText("Sample certificate preview")).toBeInTheDocument();
    expect(screen.getByText(/fictional sample preview/i)).toBeInTheDocument();
    expect(screen.getByText(/not an official award certificate/i)).toBeInTheDocument();
  });

  it("marks revoked certificates as invalid", async () => {
    mocks.getCertificateVerification.mockResolvedValue({
      ...baseCertificate,
      valid: false,
      status: "REVOKED",
      revoked_at: "2026-12-22T08:00:00Z",
    });

    renderAt("KIUTCERT-AB12CD34");

    expect(await screen.findByText("Certificate revoked")).toBeInTheDocument();
    expect(screen.getByText(/has been revoked and is no longer valid/i)).toBeInTheDocument();
  });

  it("shows a not-found state for unknown verification references", async () => {
    mocks.getCertificateVerification.mockRejectedValue(
      new ApiError(404, "NOT_FOUND", "Certificate not found."),
    );

    renderAt("UNKNOWN-REFERENCE");

    expect(await screen.findByRole("heading", { name: "Certificate not found" })).toBeInTheDocument();
    expect(screen.getByText("UNKNOWN-REFERENCE")).toBeInTheDocument();
    expect(mocks.getCertificateVerification).toHaveBeenCalledWith("UNKNOWN-REFERENCE");
  });
});
