"""Canonical challenge category taxonomy for the KIUT Cyber Competition.

The eight official categories are stored as event-owned ``ChallengeCategory``
rows. This module owns their stable slugs, display names and descriptions and
provides the server-side validation helpers used by services and views.
"""

OFFICIAL_CATEGORY_DEFINITIONS = [
    {
        "slug": "crypto",
        "name": "Crypto",
        "description": "Cryptography, encodings, ciphers, hashes and cryptographic analysis.",
        "order": 0,
    },
    {
        "slug": "web",
        "name": "Web",
        "description": "Web application security, HTTP, authentication, input validation and API security.",
        "order": 1,
    },
    {
        "slug": "pwn",
        "name": "Pwn",
        "description": "Binary exploitation, memory corruption, buffer overflows and program behaviour.",
        "order": 2,
    },
    {
        "slug": "forensic",
        "name": "Forensic",
        "description": "Digital forensics, file and metadata analysis, disk, memory and network evidence.",
        "order": 3,
    },
    {
        "slug": "osint",
        "name": "OSINT",
        "description": "Open-source intelligence, public information discovery and correlation.",
        "order": 4,
    },
    {
        "slug": "reversing",
        "name": "Reversing",
        "description": "Reverse engineering, executable and binary analysis, decompilation and disassembly.",
        "order": 5,
    },
    {
        "slug": "quantum",
        "name": "Quantum",
        "description": "Quantum computing, algorithms, circuits, cryptography and information concepts.",
        "order": 6,
    },
    {
        "slug": "blockchain",
        "name": "Blockchain",
        "description": "Smart contract analysis, blockchain transactions, Web3 security and protocol concepts.",
        "order": 7,
    },
]

# Backwards-compatible names exported for existing imports.
CATEGORY_DEFINITIONS = OFFICIAL_CATEGORY_DEFINITIONS
CATEGORY_NAMES = [item["name"] for item in OFFICIAL_CATEGORY_DEFINITIONS]
CATEGORY_SLUGS = [item["slug"] for item in OFFICIAL_CATEGORY_DEFINITIONS]
CATEGORY_BY_SLUG = {item["slug"]: item for item in OFFICIAL_CATEGORY_DEFINITIONS}
CATEGORY_BY_NAME = {item["name"].lower(): item for item in OFFICIAL_CATEGORY_DEFINITIONS}
CATEGORY_DESCRIPTIONS = {item["name"]: item["description"] for item in OFFICIAL_CATEGORY_DEFINITIONS}

# Unambiguous legacy display-name aliases used by the data migration and when
# reading old records. Ambiguous legacy values are preserved on an inactive
# ChallengeCategory row instead of being guessed.
LEGACY_CATEGORY_ALIASES = {
    "web exploitation": "web",
    "cryptography": "crypto",
    "digital forensics": "forensic",
    "reverse engineering": "reversing",
    "binary exploitation (pwn)": "pwn",
    "binary exploitation": "pwn",
    "blockchain security": "blockchain",
    "steganography": "forensic",
    "network security": "forensic",
    "networking": "forensic",
    "incident response / dfir": "forensic",
    "incident response": "forensic",
    "dfir": "forensic",
}


def normalize_category_reference(value) -> dict | None:
    """Resolve an official category by slug or exact display name."""
    if value is None:
        return None
    raw = str(value).strip()
    if not raw:
        return None
    lowered = raw.lower()
    if lowered in CATEGORY_BY_SLUG:
        return CATEGORY_BY_SLUG[lowered]
    if lowered in CATEGORY_BY_NAME:
        return CATEGORY_BY_NAME[lowered]
    return None


def ensure_official_categories(event):
    """Create the eight official category rows for an event if missing."""
    from apps.challenges.models import ChallengeCategory

    categories = []
    for item in OFFICIAL_CATEGORY_DEFINITIONS:
        category, _ = ChallengeCategory.objects.get_or_create(
            event=event,
            slug=item["slug"],
            defaults={
                "name": item["name"],
                "description": item["description"],
                "order": item["order"],
                "is_active": True,
            },
        )
        categories.append(category)
    return categories


def category_reference_for_event(event, value, *, create=False):
    """Return the event category matching a slug or display name, or None."""
    item = normalize_category_reference(value)
    if item is None:
        return None
    from apps.challenges.models import ChallengeCategory

    if create:
        ensure_official_categories(event)
    return ChallengeCategory.objects.filter(event=event, slug=item["slug"]).first()


def official_category_names() -> list[str]:
    return list(CATEGORY_NAMES)


def official_category_slugs() -> list[str]:
    return list(CATEGORY_SLUGS)
