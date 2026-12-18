"""Create or update the six official participating institutions."""

from django.core.management.base import BaseCommand

from apps.universities.official import ensure_official_universities


class Command(BaseCommand):
    help = "Create or update the six official participating institutions."

    def handle(self, *args, **options):
        _, created, updated = ensure_official_universities(update_existing=True)
        self.stdout.write(
            self.style.SUCCESS(f"Universities ready ({created} created, {updated} updated).")
        )
