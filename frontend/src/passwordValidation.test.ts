import { describe, expect, it } from "vitest";
import { assessPasswordStrength, PASSWORD_MIN_LENGTH, validatePasswordClient } from "./passwordValidation";

describe("password acceptance", () => {
  it("uses a minimum length of 8 characters", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(validatePasswordClient("abcdefgh")).toEqual([]);
    expect(validatePasswordClient("abcdefg").some((message) => message.includes("at least 8"))).toBe(true);
  });

  it("accepts common, numeric-only, lowercase-only and long mixed passwords", () => {
    expect(validatePasswordClient("password")).toEqual([]);
    expect(validatePasswordClient("password123")).toEqual([]);
    expect(validatePasswordClient("12345678")).toEqual([]);
    expect(validatePasswordClient("abcdefgh")).toEqual([]);
    expect(validatePasswordClient("correct horse battery staple")).toEqual([]);
    expect(validatePasswordClient("Strong-Pass-2026!")).toEqual([]);
  });

  it("only rejects passwords that are too short", () => {
    expect(validatePasswordClient("").some((message) => message.includes("at least 8"))).toBe(true);
    expect(validatePasswordClient("short").some((message) => message.includes("at least 8"))).toBe(true);
    expect(validatePasswordClient("1234567").some((message) => message.includes("at least 8"))).toBe(true);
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

  it("rates common and numeric-only passwords as very weak without blocking them", () => {
    expect(assessPasswordStrength("12345678")?.level).toBe(1);
    expect(assessPasswordStrength("password123")?.level).toBe(1);
    expect(assessPasswordStrength("aaaaaaaa")?.level).toBe(1);
  });
});
