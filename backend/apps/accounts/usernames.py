"""Username normalisation, validation, availability and suggestions."""

import re
import secrets
import string

USERNAME_MIN_LENGTH = 3
USERNAME_MAX_LENGTH = 30
USERNAME_PATTERN = re.compile(r"^[a-z0-9_]{3,30}$")

RESERVED_USERNAMES = {
    "admin",
    "administrator",
    "root",
    "system",
    "support",
    "staff",
    "moderator",
    "official",
    "organiser",
    "organizer",
    "kiut",
    "kiutctf",
    "digitalclub",
    "kiutdigitalclub",
    "ctf",
    "challenge",
    "challenges",
    "flag",
    "flags",
    "guest",
    "guests",
    "challenger",
    "challengers",
    "competitor",
    "competitors",
    "player",
    "login",
    "logout",
    "register",
    "signup",
    "settings",
    "account",
    "dashboard",
    "leaderboard",
    "results",
    "api",
    "www",
    "null",
    "undefined",
    "none",
    "help",
    "security",
    "owner",
    "superadmin",
    "webmaster",
}

BLOCKED_FRAGMENTS = (
    "fuck",
    "shit",
    "bitch",
    "cunt",
    "dick",
    "pussy",
    "asshole",
    "bastard",
    "nigger",
    "nigga",
    "faggot",
    "whore",
    "slut",
    "rape",
)


def normalize_username(value: str) -> str:
    return (value or "").strip().lstrip("@").lower()


def username_errors(value: str) -> list[str]:
    cleaned = normalize_username(value)
    if not cleaned:
        return ["Enter a username."]
    errors: list[str] = []
    if len(cleaned) < USERNAME_MIN_LENGTH:
        errors.append(f"Usernames must be at least {USERNAME_MIN_LENGTH} characters.")
    if len(cleaned) > USERNAME_MAX_LENGTH:
        errors.append(f"Usernames must be at most {USERNAME_MAX_LENGTH} characters.")
    if not re.fullmatch(r"[a-z0-9_]+", cleaned):
        errors.append("Use only letters, numbers and underscores.")
    if cleaned in RESERVED_USERNAMES:
        errors.append("This username is reserved. Choose another username.")
    if any(fragment in cleaned for fragment in BLOCKED_FRAGMENTS):
        errors.append("Choose a username without inappropriate language.")
    return errors


def is_valid_username(value: str) -> bool:
    return not username_errors(value)


def username_exists(value: str) -> bool:
    from apps.accounts.models import User

    cleaned = normalize_username(value)
    return User.objects.filter(username__iexact=cleaned).exists()


def username_available(value: str) -> tuple[bool, str]:
    cleaned = normalize_username(value)
    errors = username_errors(cleaned)
    if errors:
        return False, errors[0]
    if username_exists(cleaned):
        return False, "Username is already taken."
    return True, "Username is available."


def _candidate_suffixes(base: str, year: int) -> list[str]:
    candidates = [
        f"{base}_ctf",
        f"{base}_{year}",
        f"{base}_07",
        f"{base}x",
        f"{base}_01",
        f"{base}_24",
        f"{base}_ke",
        f"{base}_tz",
    ]
    alphabet = string.ascii_lowercase + string.digits
    for _ in range(30):
        candidates.append(f"{base}_{''.join(secrets.choice(alphabet) for _ in range(2))}")
    for number in range(1, 100):
        candidates.append(f"{base}{number}")
    return candidates


def suggest_usernames(value: str, *, limit: int = 4, year: int | None = None) -> list[str]:
    """Return unique, valid and currently unused suggestions for a username."""
    from django.utils import timezone

    from apps.accounts.models import User

    cleaned = normalize_username(value)
    # Keep a valid base even when the requested name is invalid or too short/long.
    base = re.sub(r"[^a-z0-9_]", "", cleaned) or "player"
    if len(base) < 2:
        base = "player"
    base = base[:22]

    if year is None:
        year = timezone.now().year

    taken = set(
        User.objects.filter(username__in=_prefilter_candidates(base, year)).values_list(
            "username", flat=True
        )
    )
    suggestions: list[str] = []
    for candidate in _candidate_suffixes(base, year):
        candidate = candidate[:USERNAME_MAX_LENGTH]
        if candidate in suggestions or candidate in taken:
            continue
        if not is_valid_username(candidate):
            continue
        suggestions.append(candidate)
        if len(suggestions) >= limit:
            break
    # Check the short list once more against the database in case of a race.
    if suggestions:
        now_taken = set(
            User.objects.filter(username__in=suggestions).values_list("username", flat=True)
        )
        suggestions = [item for item in suggestions if item not in now_taken]
    return suggestions


def _prefilter_candidates(base: str, year: int) -> list[str]:
    # Database prefilter is optional; the final check below is authoritative.
    return [item[:USERNAME_MAX_LENGTH] for item in _candidate_suffixes(base, year)]
