"""Application-specific password checks for common/breached and personal data."""

import re

from django.core.exceptions import ValidationError

# Long and common leaked passwords that Django's built-in common-password list
# does not always catch (the list is intentionally small and local).
BREACHED_PASSWORDS = {
    "123456789012345",
    "1234567890123456",
    "12345678901234567",
    "123456789012345678",
    "1234567890abcdef",
    "passwordpassword",
    "password123456",
    "password12345678",
    "password123456789",
    "qwertyuiopasdfgh",
    "qwertyuiop123456",
    "qwertyuiopasdfghjkl",
    "abcdefghijklmno",
    "abcdefghijklmnop",
    "abcdefghijklmnopqrst",
    "letmeinletmein12",
    "iloveyouiloveyou",
    "welcomewelcome123",
    "adminadminadmin12",
    "changemechangeme",
    "correcthorsebatterystaple",
    "thisisapassword",
    "thisismypassword",
    "footballfootball",
    "monkeymonkey1234",
    "dragon dragon dragon",
    "trustno1trustno1",
    "sunshinesunshine",
    "princessprincess",
    "qazwsxedcrfvtgb",
    "1qaz2wsx3edc4rfv",
    "zaq12wsxcde34rfv",
}

_SEQUENCES = (
    "012345678901234567890123456789",
    "123456789012345678901234567890",
    "abcdefghijklmnopqrstuvwxyz",
    "qwertyuiop",
    "asdfghjkl",
    "zxcvbnm",
    "qazwsxedc",
)


class KiutPasswordValidator:
    """Reject compromised, repetitive, sequential and account-derived passwords."""

    def __init__(self, breached_passwords=None):
        self.breached = {item.lower() for item in (breached_passwords or BREACHED_PASSWORDS)}

    def validate(self, password, user=None):
        cleaned = (password or "").strip().lower()
        compact = re.sub(r"[\s\-_.,!@#$%^&*()+={}\[\]|\\:;'\"<>/?`~]+", "", cleaned)
        errors: list[str] = []

        if cleaned in self.breached or compact in self.breached:
            errors.append("This password appears in a list of commonly breached passwords.")
        elif len(set(compact)) <= 2 and len(compact) >= 8:
            errors.append("This password is too repetitive and easy to guess.")
        elif any(sequence in compact for sequence in _SEQUENCES):
            errors.append("This password contains a predictable sequence of letters or numbers.")

        if user is not None:
            personal_tokens: list[str] = []
            for value in (
                getattr(user, "email", "") or "",
                getattr(user, "username", "") or "",
            ):
                value = value.strip().lower()
                if not value:
                    continue
                if "@" in value:
                    value = value.split("@", 1)[0]
                if len(value) >= 4:
                    personal_tokens.append(value)
            full_name = (getattr(user, "full_name", "") or "").strip().lower()
            personal_tokens.extend(part for part in full_name.split() if len(part) >= 4)
            if any(token and token in compact for token in personal_tokens):
                errors.append("This password must not contain your name, username or email address.")

        if errors:
            raise ValidationError(errors)

    def get_help_text(self):
        return (
            "Use at least 15 characters. Do not use common, breached, sequential or "
            "account-related passwords."
        )


def validate_no_nul_bytes(value: str) -> None:
    if "\x00" in (value or ""):
        raise ValidationError("This value contains invalid characters.")
