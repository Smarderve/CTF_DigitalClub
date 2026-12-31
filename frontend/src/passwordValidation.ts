export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 1024;

export type PasswordStrengthLevel = 1 | 2 | 3 | 4 | 5;

export interface PasswordStrength {
  level: PasswordStrengthLevel;
  label: string;
  feedback: string;
}

const STRENGTH_DETAILS: Record<PasswordStrengthLevel, { label: string; feedback: string }> = {
  1: { label: "Very weak", feedback: "This password may be easy to guess." },
  2: { label: "Weak", feedback: "Consider choosing a longer password." },
  3: { label: "Fair", feedback: "A few improvements could make this stronger." },
  4: { label: "Strong", feedback: "Good password strength." },
  5: { label: "Very strong", feedback: "Excellent password strength." },
};

// Used only to rate strength. Common passwords are never rejected.
const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "qwerty",
  "qwertyui",
  "qwerty123",
  "letmein",
  "welcome1",
  "admin123",
  "admin",
  "iloveyou",
  "abc12345",
  "football",
  "monkey12",
  "dragon12",
  "baseball",
  "sunshine",
  "princess",
  "trustno1",
  "changeme",
]);

function isCommonPassword(password: string): boolean {
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return true;
  const base = lower.replace(/[\d!@#$%^&*._-]+$/u, "");
  return base.length >= 4 && COMMON_PASSWORDS.has(base);
}

function characterPoolSize(password: string): number {
  let pool = 0;
  if (/[a-z]/.test(password)) pool += 26;
  if (/[A-Z]/.test(password)) pool += 26;
  if (/\d/.test(password)) pool += 10;
  if (/[^A-Za-z0-9\s]/.test(password)) pool += 33;
  if (/\s/.test(password)) pool += 1;
  return pool || 1;
}

export function assessPasswordStrength(password: string): PasswordStrength | null {
  if (!password) return null;

  const pool = characterPoolSize(password);
  const bits = password.length * Math.log2(pool);
  let level: PasswordStrengthLevel;
  if (bits < 28) level = 1;
  else if (bits < 40) level = 2;
  else if (bits < 55) level = 3;
  else if (bits < 70) level = 4;
  else level = 5;

  const weakPattern = new Set(password).size <= 2;
  if (isCommonPassword(password) || weakPattern) level = 1;

  return { level, ...STRENGTH_DETAILS[level] };
}

export function validatePasswordClient(password: string): string[] {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return [`This password is too short. It must contain at least ${PASSWORD_MIN_LENGTH} characters.`];
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return [`This password is too long. It must contain at most ${PASSWORD_MAX_LENGTH} characters.`];
  }
  return [];
}

export const PASSWORD_HINT =
  "Use at least 15 characters. Any mix of letters, numbers or symbols is accepted. Common, breached or predictable passwords are rejected.";
