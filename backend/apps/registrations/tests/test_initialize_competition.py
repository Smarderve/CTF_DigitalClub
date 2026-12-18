from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase
from django.utils import timezone

from apps.accounts.models import User
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.registrations.models import Registration
from apps.universities.models import University, UniversityAllocation


class InitializeCompetitionCommandTests(TestCase):
    def run_command(self, **overrides):
        now = timezone.now()
        options = {
            "registration_opens_at": (now - timedelta(hours=1)).isoformat(),
            "registration_closes_at": (now + timedelta(days=2)).isoformat(),
            "starts_at": (now + timedelta(days=10)).isoformat(),
            "ends_at": (now + timedelta(days=11)).isoformat(),
        }
        options.update(overrides)
        call_command("initialize_competition", stdout=StringIO(), **options)

    def test_creates_six_institutions_allocations_and_open_event(self):
        self.run_command()

        universities = list(University.objects.order_by("short_name"))
        self.assertEqual(
            [item.short_name for item in universities],
            ["CBE", "DIT", "IFM", "KIUT", "UDSM", "UNIQUEACADEMY"],
        )
        self.assertTrue(all(item.active for item in universities))
        kiut = University.objects.get(short_name="KIUT")
        self.assertEqual(kiut.name, "Kampala International University in Tanzania")
        self.assertEqual(kiut.type, University.Type.KIUT)
        unique = University.objects.get(short_name="UNIQUEACADEMY")
        self.assertEqual(unique.name, "Unique Academy")
        self.assertEqual(unique.type, University.Type.OTHER)

        event = Event.objects.get(slug="kiut-cyber-competition")
        self.assertEqual(event.name, "KIUT Cyber Competition")
        self.assertEqual(event.timezone, "Africa/Dar_es_Salaam")
        self.assertEqual(event.state, Event.State.REGISTRATION_OPEN)
        self.assertIsNone(event.competitor_capacity)
        self.assertIsNone(event.guest_capacity)
        self.assertIn("KIUT Digital Club", event.description)
        self.assertNotIn("CTF", event.description)
        self.assertIsNotNone(event.published_at)

        allocations = {
            item.university.short_name: item
            for item in UniversityAllocation.objects.filter(event=event).select_related("university")
        }
        self.assertEqual(len(allocations), 6)
        for short_name, allocation in allocations.items():
            self.assertEqual(allocation.competitor_limit, 5)
            if short_name == "KIUT":
                self.assertIsNone(allocation.guest_limit)
            else:
                self.assertEqual(allocation.guest_limit, 10)

        self.assertEqual(Challenge.objects.count(), 0)
        self.assertEqual(Registration.objects.count(), 0)
        self.assertEqual(User.objects.count(), 0)

    def test_repeated_run_is_idempotent(self):
        self.run_command()
        event = Event.objects.get(slug="kiut-cyber-competition")
        allocation_count = UniversityAllocation.objects.filter(event=event).count()

        self.run_command()

        self.assertEqual(University.objects.count(), 6)
        self.assertEqual(Event.objects.count(), 1)
        self.assertEqual(UniversityAllocation.objects.filter(event=event).count(), allocation_count)
        event.refresh_from_db()
        self.assertEqual(event.state, Event.State.REGISTRATION_OPEN)

    def test_existing_institution_is_updated_not_duplicated(self):
        University.objects.create(
            name="Old KIUT Name",
            short_name="KIUT",
            type=University.Type.OTHER,
            active=False,
        )

        self.run_command()

        self.assertEqual(University.objects.count(), 6)
        kiut = University.objects.get(short_name="KIUT")
        self.assertEqual(kiut.name, "Kampala International University in Tanzania")
        self.assertEqual(kiut.type, University.Type.KIUT)
        self.assertTrue(kiut.active)

    def test_future_registration_opens_leaves_event_published(self):
        now = timezone.now()
        self.run_command(
            registration_opens_at=(now + timedelta(days=1)).isoformat(),
            registration_closes_at=(now + timedelta(days=2)).isoformat(),
            starts_at=(now + timedelta(days=10)).isoformat(),
            ends_at=(now + timedelta(days=11)).isoformat(),
        )

        event = Event.objects.get(slug="kiut-cyber-competition")
        self.assertEqual(event.state, Event.State.PUBLISHED)
        self.assertIsNotNone(event.published_at)

    def test_invalid_date_sequence_is_rejected_before_creating_data(self):
        now = timezone.now()
        with self.assertRaises(CommandError):
            self.run_command(
                registration_opens_at=(now + timedelta(days=2)).isoformat(),
                registration_closes_at=(now + timedelta(days=1)).isoformat(),
            )

        self.assertEqual(University.objects.count(), 0)
        self.assertEqual(Event.objects.count(), 0)

    def test_naive_datetime_is_rejected(self):
        with self.assertRaises(CommandError):
            self.run_command(registration_opens_at="2027-01-10T08:00:00")
