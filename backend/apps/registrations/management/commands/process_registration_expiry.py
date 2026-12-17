"""Expire stale reservation holds and send expiry warnings.

Run this command from cron, systemd timer or Windows Task Scheduler. It does
not need Redis or Celery and does not depend on the applicant visiting the site.
"""

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.registrations.services import expire_stale_reservations


class Command(BaseCommand):
    help = "Expire stale registration reservations, release slots and send notification warnings."

    def handle(self, *args, **options):
        result = expire_stale_reservations(now=timezone.now())
        self.stdout.write(
            self.style.SUCCESS(
                f"Expired {result['expired']} reservation(s); sent {result['warnings_sent']} expiry warning(s)."
            )
        )
