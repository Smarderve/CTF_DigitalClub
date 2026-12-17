export const PASSWORD_MIN_LENGTH = 8;

const COMMON_PASSWORDS = new Set([
  "password",
  "password1",
  "password123",
  "12345678",
  "123456789",
  "qwertyui",
  "qwerty123",
  "letmein",
  "welcome1",
  "admin123",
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

export function validatePasswordClient(password: string): string[] {
  const errors: string[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    errors.push(`This password is too short. It must contain at least ${PASSWORD_MIN_LENGTH} characters.`);
  }
  if (/^\d+$/.test(password)) {
    errors.push("This password is entirely numeric.");
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    errors.push("This password is too common.");
  }
  return errors;
}

export const PASSWORD_HINT =
  "Use at least 8 characters. Letters, numbers and symbols are all optional. Do not use a common or entirely numeric password. Long passphrases are welcome.";
