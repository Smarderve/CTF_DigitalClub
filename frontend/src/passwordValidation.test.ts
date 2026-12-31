import { describe, expect, it } from "vitest";
import {
  assessPasswordStrength,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  validatePasswordClient,
} from "./passwordValidation";

describe("password acceptance", () => {
  it("uses a minimum length of 15 characters and a maximum of 1024", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(15);
    expect(PASSWORD_MAX_LENGTH).toBe(1024);
    expect(validatePasswordClient("abcdefghijklmno")).toEqual([]);
    expect(validatePasswordClient("abcdefghijklmn").some((message) => message.includes("at least 15"))).toBe(true);
    expect(
      validatePasswordClient("a".repeat(1025)).some((message) => message.includes("at most 1024")),
    ).toBe(true);
  });

  it("accepts long passphrases without composition rules", () => {
    expect(validatePasswordClient("correct horse battery staple")).toEqual([]);
    expect(validatePasswordClient("Strong-Pass-2026!")).toEqual([]);
    expect(validatePasswordClient("this is a passphrase with spaces")).toEqual([]);
  });

  it("rejects short passwords regardless of complexity", () => {
    expect(validatePasswordClient("").some((message) => message.includes("at least 15"))).toBe(true);
    expect(validatePasswordClient("Short-Pass-1!").some((message) => message.includes("at least 15"))).toBe(true);
  });

  it("keeps spaces and capitalization exactly as entered", () => {
    const passphrase = "  Mixed Case Passphrase 2026  ";
    expect(validatePasswordClient(passphrase)).toEqual([]);
  });
});

describe("password strength assessment", () => {
  it("returns no assessment for an empty password", () => {
    expect(assessPasswordStrength("")).toBeNull();
  });

  it("shows all five levels with the matching labels and feedback", () => {
    expect(assessPasswordStrength("password")).toEqual({
      level: 1,
      label: "Very weak",
      feedback: "This password may be easy to guess.",
    });
    expect(assessPasswordStrength("abcdefgh")).toEqual({
      level: 2,
      label: "Weak",
      feedback: "Consider choosing a longer password.",
    });
    expect(assessPasswordStrength("abcdefghij")).toEqual({
      level: 3,
      label: "Fair",
      feedback: "A few improvements could make this stronger.",
    });
    expect(assessPasswordStrength("abcdefgh1234")).toEqual({
      level: 4,
      label: "Strong",
      feedback: "Good password strength.",
    });
    expect(assessPasswordStrength("Strong-Pass-2026!")).toEqual({
      level: 5,
      label: "Very strong",
      feedback: "Excellent password strength.",
    });
  });

  it("rates common and numeric-only passwords as very weak", () => {
    expect(assessPasswordStrength("12345678")?.level).toBe(1);
    expect(assessPasswordStrength("password123")?.level).toBe(1);
    expect(assessPasswordStrength("aaaaaaaa")?.level).toBe(1);
  });
});
