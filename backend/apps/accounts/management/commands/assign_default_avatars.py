"""Safely assign default avatar variants to existing accounts without one.

This command is idempotent: accounts with an assigned variant are never
changed. Profile photos, roles, permissions and all other data are preserved.
"""

from django.core.management.base import BaseCommand, CommandError

from apps.accounts import avatars
from apps.accounts.models import User


class Command(BaseCommand):
    help = "Assign unique default avatar variants to accounts that do not have one yet."

    def handle(self, *args, **options):
        try:
            assigned = avatars.backfill_avatar_variants(User)
        except avatars.AvatarVariantExhausted as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(
            self.style.SUCCESS(
                f"Assigned {assigned} default avatar variant(s); catalog size is {avatars.variant_count()}."
            )
        )
