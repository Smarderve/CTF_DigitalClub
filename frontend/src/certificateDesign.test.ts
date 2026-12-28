import { describe, expect, it } from "vitest";
import { SAMPLE_CERTIFICATE_TYPES, WINNER_POSITION_OPTIONS } from "./certificateDesign";

describe("certificate presentation options", () => {
  it("covers all three certificate categories with the official titles", () => {
    expect(SAMPLE_CERTIFICATE_TYPES).toEqual([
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
    ]);
    const guest = SAMPLE_CERTIFICATE_TYPES.find((option) => option.type === "GUEST_ATTENDANCE");
    expect(guest?.title).not.toContain("Participation");
  });

  it("offers first, second and third place for winner certificate previews", () => {
    expect(WINNER_POSITION_OPTIONS).toEqual([
      { position: 1, label: "First Place" },
      { position: 2, label: "Second Place" },
      { position: 3, label: "Third Place" },
    ]);
  });
});
