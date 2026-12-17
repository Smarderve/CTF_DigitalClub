from django.core.management.base import BaseCommand

from apps.registrations.services import expire_stale_reservations


class Command(BaseCommand):
    help = "Expire stale registration reservations and release capacity."

    def handle(self, *args, **options):
        result = expire_stale_reservations()
        self.stdout.write(self.style.SUCCESS(f"Expired: {result.get('expired', result)}"))
