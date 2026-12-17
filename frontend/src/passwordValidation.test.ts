import { describe, expect, it } from "vitest";
import { PASSWORD_MIN_LENGTH, validatePasswordClient } from "./passwordValidation";

describe("password validation", () => {
  it("uses a minimum length of 8 characters", () => {
    expect(PASSWORD_MIN_LENGTH).toBe(8);
    expect(validatePasswordClient("abcdefgh")).toEqual([]);
    expect(validatePasswordClient("abcdefg").some((message) => message.includes("at least 8"))).toBe(true);
  });

  it("allows long passphrases without composition rules", () => {
    expect(validatePasswordClient("correct horse battery staple")).toEqual([]);
    expect(validatePasswordClient("letters only passphrase")).toEqual([]);
  });

  it("rejects entirely numeric and common passwords", () => {
    expect(validatePasswordClient("12345678")).toContain("This password is entirely numeric.");
    expect(validatePasswordClient("password")).toContain("This password is too common.");
  });
});
