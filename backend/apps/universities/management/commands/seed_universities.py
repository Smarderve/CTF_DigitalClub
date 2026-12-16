"""Seed a small set of active universities for local development."""

from django.core.management.base import BaseCommand

from apps.universities.models import University

DEFAULT_UNIVERSITIES = [
    ("KIUT", "Kampala International University in Tanzania", University.Type.KIUT),
    ("UDSM", "University of Dar es Salaam", University.Type.OTHER),
    ("NM-AIST", "Nelson Mandela African Institution of Science and Technology", University.Type.OTHER),
]


class Command(BaseCommand):
    help = "Create development university records if they do not exist."

    def handle(self, *args, **options):
        created = 0
        for short_name, name, kind in DEFAULT_UNIVERSITIES:
            _, was_created = University.objects.get_or_create(
                short_name=short_name,
                defaults={"name": name, "type": kind, "active": True},
            )
            created += int(was_created)
        self.stdout.write(self.style.SUCCESS(f"Universities ready ({created} created)."))
