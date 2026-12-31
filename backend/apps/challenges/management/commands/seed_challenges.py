"""Seed 50 original, static, solvable CTF challenges.

Flags are stored on the server only and written to the database as HMAC hashes.
Each challenge carries a private administrator solution_guide that is never
returned to participants. Seed attachments are generated deterministically and
are never rewritten once present.

Usage:
    python manage.py seed_challenges --event kiut-cyber-competition
"""

import hashlib
import os

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand, CommandError

from apps.challenges import services as challenge_services
from apps.challenges.categories import ensure_official_categories, normalize_category_reference
from apps.challenges.management.commands._seed_content import CHALLENGES
from apps.challenges.models import Challenge, ChallengeAttachment, Hint
from apps.events.models import Event
from apps.submissions.models import Solve, Submission


class Command(BaseCommand):
    help = "Create or refresh the 50 built-in original CTF challenges for an event."

    def add_arguments(self, parser):
        parser.add_argument(
            "--event",
            default=getattr(settings, "CONFIGURED_COMPETITION_SLUG", "kiut-cyber-competition"),
            help="Event slug that receives the challenges.",
        )
        parser.add_argument(
            "--first-blood-bonus",
            type=int,
            default=None,
            help="Optionally configure the event first-blood bonus points (non-negative integer).",
        )
        parser.add_argument(
            "--create-only",
            action="store_true",
            help=(
                "Create only missing seed challenges and skip any challenge that already exists. "
                "Existing titles, flags, states, hints, attachments and custom challenges are never changed."
            ),
        )

    def handle(self, *args, **options):
        slug = options["event"]
        event = Event.objects.filter(slug=slug).first()
        if event is None:
            raise CommandError(
                f"Event '{slug}' was not found. Create or configure the event first, then run this command."
            )
        bonus = options.get("first_blood_bonus")
        if bonus is not None:
            if bonus < 0:
                raise CommandError("--first-blood-bonus must be zero or greater.")
            event.first_blood_bonus_points = bonus
            event.save(update_fields=["first_blood_bonus_points", "updated_at"])
        create_only = bool(options.get("create_only"))
        categories_by_slug = {category.slug: category for category in ensure_official_categories(event)}
        created = 0
        updated = 0
        skipped = 0
        attachments_created = 0
        for index, item in enumerate(CHALLENGES, start=1):
            if create_only and Challenge.objects.filter(event=event, slug=item["slug"]).exists():
                skipped += 1
                continue
            category_reference = normalize_category_reference(item["category"])
            if category_reference is None:
                raise CommandError(f"Seed challenge '{item['slug']}' uses an unknown category: {item['category']}")
            flag_hash = challenge_services.hash_flag(challenge_services.normalize_flag(item["flag"]))
            defaults = {
                "title": item["title"],
                "category": categories_by_slug[category_reference["slug"]],
                "difficulty": item["difficulty"],
                "points_mode": Challenge.PointsMode.FIXED,
                "fixed_points": item["points"],
                "first_blood_bonus_points": item.get("first_blood_bonus"),
                "description": item["description"],
                "solution_guide": item["solution_guide"],
                "state": Challenge.State.PUBLISHED,
                "release_at": None,
                "order": index,
                "flag_hash": flag_hash,
                "case_sensitive_flag": False,
                "trim_whitespace_flag": True,
            }
            if create_only:
                challenge = Challenge.objects.create(event=event, slug=item["slug"], **defaults)
                was_created = True
            else:
                challenge, was_created = Challenge.objects.update_or_create(
                    event=event,
                    slug=item["slug"],
                    defaults=defaults,
                )
            if item.get("hint"):
                title, body = item["hint"]
                Hint.objects.update_or_create(
                    challenge=challenge,
                    order=1,
                    defaults={"title": title, "body": body, "released": True},
                )
            for spec in item.get("attachments", []):
                existing = ChallengeAttachment.objects.filter(
                    challenge=challenge,
                    original_name=spec["filename"],
                    removed_at__isnull=True,
                ).first()
                if existing is not None and existing.file:
                    continue
                data = spec["content"]
                if isinstance(data, str):
                    data = data.encode("utf-8")
                digest = hashlib.sha256(data).hexdigest()
                attachment = ChallengeAttachment(
                    challenge=challenge,
                    original_name=spec["filename"][:255],
                    content_type=spec.get("content_type", "application/octet-stream")[:100],
                    size=len(data),
                    sha256=digest,
                    uploaded_by=None,
                )
                extension = os.path.splitext(spec["filename"])[1].lower() or ".bin"
                attachment.file.save(f"{digest[:24]}{extension}", ContentFile(data), save=False)
                attachment.save()
                attachments_created += 1
            if was_created:
                created += 1
            else:
                updated += 1

        retired = 0
        disabled_retired = 0
        if not create_only:
            seeded_slugs = {item["slug"] for item in CHALLENGES}
            for stale in Challenge.objects.filter(event=event).exclude(slug__in=seeded_slugs):
                has_history = (
                    Solve.objects.filter(challenge=stale).exists()
                    or Submission.objects.filter(challenge=stale).exists()
                )
                if has_history:
                    if stale.state != Challenge.State.DISABLED:
                        stale.state = Challenge.State.DISABLED
                        stale.save(update_fields=["state", "updated_at"])
                    disabled_retired += 1
                else:
                    for attachment in stale.attachments.all():
                        if attachment.file:
                            try:
                                attachment.file.delete(save=False)
                            except OSError:
                                pass
                    stale.delete()
                    retired += 1
        self.stdout.write(
            self.style.SUCCESS(
                f"Challenges ready for {event.slug}: {created} created, {updated} updated, "
                f"{skipped} skipped, {len(CHALLENGES)} total, {attachments_created} attachments created, "
                f"{retired} removed, {disabled_retired} retired with preserved history."
            )
        )
