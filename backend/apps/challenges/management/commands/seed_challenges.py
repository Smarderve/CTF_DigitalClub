"""Seed a small set of real, static, solvable CTF challenges.

Flags are stored here on the server only and written to the database as HMAC
hashes. No flag is returned by challenge API payloads.

Usage:
    python manage.py seed_challenges --event kiut-cyber-competition
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.challenges import services as challenge_services
from apps.challenges.models import Challenge, Hint
from apps.events.models import Event

CHALLENGES = [
    {
        "slug": "layers-of-welcome",
        "title": "Layers of Welcome",
        "category": "Miscellaneous",
        "difficulty": Challenge.Difficulty.EASY,
        "points": 50,
        "flag": "flag{rot13_is_not_encryption}",
        "description": (
            "Description\n"
            "A welcome note was encoded with a simple letter rotation. Decode it to find the flag.\n\n"
            "Materials\n"
            "synt{ebg13_vf_abg_rapelcgvba}"
        ),
        "hint": ("Free hint", "ROT13 shifts each letter by 13 places and is its own inverse."),
    },
    {
        "slug": "base64-warm-up",
        "title": "Base64 Warm-up",
        "category": "Cryptography",
        "difficulty": Challenge.Difficulty.EASY,
        "points": 100,
        "flag": "flag{base64_is_not_encryption}",
        "description": (
            "Description\n"
            "Base64 changes how data is written. It does not encrypt it. Decode the string below.\n\n"
            "Materials\n"
            "ZmxhZ3tiYXNlNjRfaXNfbm90X2VuY3J5cHRpb259"
        ),
        "hint": ("Free hint", "Base64 text often ends with = padding."),
    },
    {
        "slug": "caesars-gate",
        "title": "Caesar's Gate",
        "category": "Cryptography",
        "difficulty": Challenge.Difficulty.EASY,
        "points": 100,
        "flag": "flag{caesar_shift_three}",
        "description": (
            "Description\n"
            "A guard moved every letter forward by three places. Reverse the shift to recover the flag.\n\n"
            "Materials\n"
            "iodj{fdhvdu_vkliw_wkuhh}"
        ),
        "hint": None,
    },
    {
        "slug": "source-review",
        "title": "Source Review",
        "category": "Web Exploitation",
        "difficulty": Challenge.Difficulty.EASY,
        "points": 100,
        "flag": "flag{source_review_wins}",
        "description": (
            "Description\n"
            "This is a static source-audit challenge. No live server is used. Read the PHP snippet, "
            "find the debug cookie value that passes the check, and recover the flag that the code prints.\n\n"
            "Instructions\n"
            "Decode the base64 cookie value and follow the branch that prints the flag.\n\n"
            "Materials\n"
            "<?php\n"
            "// admin.php\n"
            "$token = $_COOKIE['debug'] ?? '';\n"
            "if (base64_decode($token) === 'letmein') {\n"
            "    echo 'flag{' . 'source_' . 'review_' . 'wins' . '}';\n"
            "}\n"
            "?>"
        ),
        "hint": ("Free hint", "The value bGV0bWVpbg== decodes to letmein."),
    },
    {
        "slug": "tiny-check",
        "title": "Tiny Check",
        "category": "Reverse Engineering",
        "difficulty": Challenge.Difficulty.MEDIUM,
        "points": 150,
        "flag": "flag{xor_is_reversible}",
        "description": (
            "Description\n"
            "A small checker compares each byte of your input against a target array.\n"
            "Recover the input that passes the check.\n\n"
            "Instructions\n"
            "The check applies one XOR operation to every byte in order. Reverse the same operation.\n\n"
            "Materials\n"
            "for (int i = 0; i < len; i++) {\n"
            "    if ((input[i] ^ 0x2A) != target[i]) return 0;\n"
            "}\n"
            "return 1;\n"
            "\n"
            "target = { 0x4c, 0x46, 0x4b, 0x4d, 0x51, 0x52, 0x45, 0x58, 0x75, 0x43, 0x59,\n"
            "           0x75, 0x58, 0x4f, 0x5c, 0x4f, 0x58, 0x59, 0x43, 0x48, 0x46, 0x4f, 0x57 }"
        ),
        "hint": ("Free hint", "XOR is reversible: byte = target[i] ^ 0x2A."),
    },
    {
        "slug": "log-signal",
        "title": "Log Signal",
        "category": "Digital Forensics",
        "difficulty": Challenge.Difficulty.EASY,
        "points": 100,
        "flag": "flag{logs_never_lie}",
        "description": (
            "Description\n"
            "An access log was captured during an incident. One request carries a hidden value.\n"
            "Inspect the log and recover the flag.\n\n"
            "Materials\n"
            "10.20.4.18 - - [21/Dec/2026:09:14:02 +0300] \"GET /index.html HTTP/1.1\" 200 512\n"
            "10.20.4.18 - - [21/Dec/2026:09:14:09 +0300] \"GET /upload?note=ZmxhZ3tsb2dzX25ldmVyX2xpZX0= HTTP/1.1\" 200 87\n"
            "10.20.4.18 - - [21/Dec/2026:09:14:15 +0300] \"GET /favicon.ico HTTP/1.1\" 404 0"
        ),
        "hint": None,
    },
]


class Command(BaseCommand):
    help = "Create or refresh the built-in static CTF challenges for an event."

    def add_arguments(self, parser):
        parser.add_argument(
            "--event",
            default=getattr(settings, "CONFIGURED_COMPETITION_SLUG", "kiut-cyber-competition"),
            help="Event slug that receives the challenges.",
        )

    def handle(self, *args, **options):
        slug = options["event"]
        event = Event.objects.filter(slug=slug).first()
        if event is None:
            raise CommandError(
                f"Event '{slug}' was not found. Create or configure the event first, then run this command."
            )
        created = 0
        updated = 0
        for index, item in enumerate(CHALLENGES, start=1):
            flag_hash = challenge_services.hash_flag(challenge_services.normalize_flag(item["flag"]))
            challenge, was_created = Challenge.objects.update_or_create(
                event=event,
                slug=item["slug"],
                defaults={
                    "title": item["title"],
                    "category": item["category"],
                    "difficulty": item["difficulty"],
                    "points_mode": Challenge.PointsMode.FIXED,
                    "fixed_points": item["points"],
                    "description": item["description"],
                    "state": Challenge.State.PUBLISHED,
                    "release_at": None,
                    "order": index,
                    "flag_hash": flag_hash,
                    "case_sensitive_flag": False,
                    "trim_whitespace_flag": True,
                },
            )
            if item["hint"]:
                title, body = item["hint"]
                Hint.objects.update_or_create(
                    challenge=challenge,
                    order=1,
                    defaults={"title": title, "body": body, "released": True},
                )
            if was_created:
                created += 1
            else:
                updated += 1
        self.stdout.write(
            self.style.SUCCESS(
                f"Challenges ready for {event.slug}: {created} created, {updated} updated, "
                f"{len(CHALLENGES)} total."
            )
        )
