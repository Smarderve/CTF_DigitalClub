from django.core.management.base import BaseCommand

from apps.audit.retention import run_retention


class Command(BaseCommand):
    help = "Run retention, anonymization and deletion schedules (D-15)."

    def handle(self, *args, **options):
        runs = run_retention()
        self.stdout.write(self.style.SUCCESS(f"Retention runs: {len(runs)}"))
        for run in runs:
            self.stdout.write(f"{run.category}: affected={run.affected_count} skipped={run.skipped_count}")
