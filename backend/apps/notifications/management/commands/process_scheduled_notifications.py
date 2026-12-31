"""Run scheduled notification processing outside HTTP GET requests.

Run this command from cron, a systemd timer, Windows Task Scheduler or an
external scheduler on Render. It is idempotent and safe to run repeatedly.
"""

from django.core.management.base import BaseCommand

from apps.notifications.services import process_scheduled_notifications


class Command(BaseCommand):
    help = "Publish due announcements and send scheduled competition/challenge notifications."

    def handle(self, *args, **options):
        process_scheduled_notifications()
        self.stdout.write(self.style.SUCCESS("Scheduled notification processing completed."))
