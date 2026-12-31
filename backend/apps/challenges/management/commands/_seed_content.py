"""Combined original 50-challenge seed pack with the eight official categories."""

from apps.challenges.categories import CATEGORY_NAMES

from ._seed_content_a import CHALLENGES as _PART_A
from ._seed_content_b import CHALLENGES as _PART_B
from ._seed_content_new import CHALLENGES as _PART_NEW

# Existing original challenges kept and assigned to the eight official categories.
# slug -> (category, difficulty, points)
SELECTED_EXISTING = {
    # Web (8)
    "source-review": ("Web", "EASY", 120),
    "header-archaeologist": ("Web", "EASY", 110),
    "quiet-login-form": ("Web", "EASY", 130),
    "path-traversal-preview": ("Web", "MEDIUM", 240),
    "jwt-none-algorithm": ("Web", "MEDIUM", 280),
    "ssrf-metadata-guard": ("Web", "MEDIUM", 260),
    "sql-blind-riddle": ("Web", "HARD", 440),
    "deserialization-vault": ("Web", "HARD", 460),
    # Crypto (6)
    "base64-warm-up": ("Crypto", "EASY", 100),
    "caesars-gate": ("Crypto", "EASY", 120),
    "affine-lockbox": ("Crypto", "EASY", 130),
    "vigenere-ledger": ("Crypto", "MEDIUM", 240),
    "xor-signal": ("Crypto", "MEDIUM", 260),
    "small-rsa-recovery": ("Crypto", "HARD", 460),
    # Forensic (5)
    "log-signal": ("Forensic", "EASY", 130),
    "browser-history-ghost": ("Forensic", "EASY", 120),
    "image-exif-card": ("Forensic", "EASY", 140),
    "deleted-invoice-filecarve": ("Forensic", "MEDIUM", 260),
    "disk-journal-carver": ("Forensic", "HARD", 470),
    # OSINT (5)
    "fictional-directory": ("OSINT", "EASY", 130),
    "registrar-riddle": ("OSINT", "EASY", 120),
    "coordination-hub": ("OSINT", "MEDIUM", 250),
    "popup-geolocation": ("OSINT", "MEDIUM", 260),
    "username-pivot": ("OSINT", "MEDIUM", 270),
    # Reversing (4)
    "math-check": ("Reversing", "EASY", 120),
    "bytecode-basics": ("Reversing", "EASY", 130),
    "tiny-check": ("Reversing", "MEDIUM", 260),
    "license-key-labyrinth": ("Reversing", "HARD", 420),
    # Forensics - steganography (3)
    "metadata-whisper": ("Forensic", "EASY", 120),
    "low-bit-lantern": ("Forensic", "MEDIUM", 250),
    "audio-static-hard": ("Forensic", "HARD", 430),
    # Miscellaneous mapped to official categories where unambiguous (3)
    "layers-of-welcome": ("Crypto", "EASY", 100),
    "qr-recovery": ("Forensic", "EASY", 140),
    "impossible-ledger": ("Forensic", "HARD", 400),
    # Network security - forensic packet analysis (2)
    "dns-exfil-capture": ("Forensic", "MEDIUM", 260),
    "tcp-credential-replay": ("Forensic", "HARD", 450),
    # Incident response / DFIR - forensic (2)
    "mail-header-trail": ("Forensic", "MEDIUM", 300),
    "timeline-of-access": ("Forensic", "MEDIUM", 320),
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
