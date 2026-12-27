"""Combined original 50-challenge seed pack with the 15-category taxonomy."""

from apps.challenges.categories import CATEGORY_NAMES

from ._seed_content_a import CHALLENGES as _PART_A
from ._seed_content_b import CHALLENGES as _PART_B
from ._seed_content_new import CHALLENGES as _PART_NEW

# Existing original challenges kept and assigned to the 15-category taxonomy.
# slug -> (category, difficulty, points)
SELECTED_EXISTING = {
    # Web Exploitation (8)
    "source-review": ("Web Exploitation", "EASY", 120),
    "header-archaeologist": ("Web Exploitation", "EASY", 110),
    "quiet-login-form": ("Web Exploitation", "EASY", 130),
    "path-traversal-preview": ("Web Exploitation", "MEDIUM", 240),
    "jwt-none-algorithm": ("Web Exploitation", "MEDIUM", 280),
    "ssrf-metadata-guard": ("Web Exploitation", "MEDIUM", 260),
    "sql-blind-riddle": ("Web Exploitation", "HARD", 440),
    "deserialization-vault": ("Web Exploitation", "HARD", 460),
    # Cryptography (6)
    "base64-warm-up": ("Cryptography", "EASY", 100),
    "caesars-gate": ("Cryptography", "EASY", 120),
    "affine-lockbox": ("Cryptography", "EASY", 130),
    "vigenere-ledger": ("Cryptography", "MEDIUM", 240),
    "xor-signal": ("Cryptography", "MEDIUM", 260),
    "small-rsa-recovery": ("Cryptography", "HARD", 460),
    # Digital Forensics (5)
    "log-signal": ("Digital Forensics", "EASY", 130),
    "browser-history-ghost": ("Digital Forensics", "EASY", 120),
    "image-exif-card": ("Digital Forensics", "EASY", 140),
    "deleted-invoice-filecarve": ("Digital Forensics", "MEDIUM", 260),
    "disk-journal-carver": ("Digital Forensics", "HARD", 470),
    # OSINT (5)
    "fictional-directory": ("OSINT", "EASY", 130),
    "registrar-riddle": ("OSINT", "EASY", 120),
    "coordination-hub": ("OSINT", "MEDIUM", 250),
    "popup-geolocation": ("OSINT", "MEDIUM", 260),
    "username-pivot": ("OSINT", "MEDIUM", 270),
    # Reverse Engineering (4)
    "math-check": ("Reverse Engineering", "EASY", 120),
    "bytecode-basics": ("Reverse Engineering", "EASY", 130),
    "tiny-check": ("Reverse Engineering", "MEDIUM", 260),
    "license-key-labyrinth": ("Reverse Engineering", "HARD", 420),
    # Steganography (3)
    "metadata-whisper": ("Steganography", "EASY", 120),
    "low-bit-lantern": ("Steganography", "MEDIUM", 250),
    "audio-static-hard": ("Steganography", "HARD", 430),
    # Miscellaneous (3)
    "layers-of-welcome": ("Miscellaneous", "EASY", 100),
    "qr-recovery": ("Miscellaneous", "EASY", 140),
    "impossible-ledger": ("Miscellaneous", "HARD", 400),
    # Network Security (2)
    "dns-exfil-capture": ("Network Security", "MEDIUM", 260),
    "tcp-credential-replay": ("Network Security", "HARD", 450),
    # Incident Response / DFIR (2)
    "mail-header-trail": ("Incident Response / DFIR", "MEDIUM", 300),
    "timeline-of-access": ("Incident Response / DFIR", "MEDIUM", 320),
}

DIFFICULTY_RANGES = {
    "EASY": (100, 200),
    "MEDIUM": (200, 350),
    "HARD": (350, 500),
    "INSANE": (500, 750),
}


def _first_blood_bonus(points: int) -> int:
    return max(25, int(round(points * 0.25 / 5)) * 5)


def _build_catalog():
    existing = {item["slug"]: item for item in _PART_A + _PART_B}
    catalog = []
    for slug, (category, difficulty, points) in SELECTED_EXISTING.items():
        source = existing.get(slug)
        if source is None:
            raise ValueError(f"Seed content missing existing challenge: {slug}")
        item = dict(source)
        item["category"] = category
        item["difficulty"] = difficulty
        item["points"] = points
        item["first_blood_bonus"] = _first_blood_bonus(points)
        catalog.append(item)
    for source in _PART_NEW:
        item = dict(source)
        item["first_blood_bonus"] = _first_blood_bonus(int(item["points"]))
        catalog.append(item)
    order = {name: index for index, name in enumerate(CATEGORY_NAMES)}
    catalog.sort(key=lambda item: (order.get(item["category"], 999), int(item["points"]), item["title"]))
    return catalog


CHALLENGES = _build_catalog()

if len(CHALLENGES) != 50:
    raise ValueError(f"The challenge catalogue must contain exactly 50 challenges, found {len(CHALLENGES)}.")
if len({item["slug"] for item in CHALLENGES}) != 50:
    raise ValueError("Challenge slugs must be unique.")
for _item in CHALLENGES:
    _low, _high = DIFFICULTY_RANGES[_item["difficulty"]]
    if not (_low <= int(_item["points"]) <= _high):
        raise ValueError(f"{_item['slug']} points {_item['points']} are outside the {_item['difficulty']} range.")
