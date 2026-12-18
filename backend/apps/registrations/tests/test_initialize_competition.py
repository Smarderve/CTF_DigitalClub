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
        output = StringIO()
        options = {key: value for key, value in overrides.items() if value is not None}
        call_command("initialize_competition", stdout=output, **options)
        return output.getvalue()

    def test_creates_six_institutions_allocations_and_immediately_open_event(self):
        output = self.run_command()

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
        self.assertTrue(event.registration_window_open())
        self.assertIsNone(event.registration_closes_at)
        self.assertEqual(event.starts_at.isoformat(), "2027-02-20T05:00:00+00:00")
        self.assertEqual(event.ends_at.isoformat(), "2027-02-20T17:00:00+00:00")
        self.assertIsNone(event.competitor_capacity)
        self.assertIsNone(event.guest_capacity)
        self.assertIn("KIUT Digital Club", event.description)
        self.assertIsNotNone(event.published_at)

        allocations = {
            item.university.short_name: item
            for item in UniversityAllocation.objects.filter(event=event).select_related("university")
        }
        self.assertEqual(len(allocations), 6)
        self.assertEqual(sum(item.competitor_limit for item in allocations.values()), 30)
        for short_name, allocation in allocations.items():
            self.assertEqual(allocation.competitor_limit, 5)
            if short_name == "KIUT":
                self.assertIsNone(allocation.guest_limit)
            else:
                self.assertEqual(allocation.guest_limit, 10)
        self.assertIn("6 created", output)
        self.assertIn("Registration opened.", output)

        self.assertEqual(Challenge.objects.count(), 0)
        self.assertEqual(Registration.objects.count(), 0)
        self.assertEqual(User.objects.count(), 0)

    def test_repeated_run_is_idempotent_and_preserves_existing_records(self):
        self.run_command()
        event = Event.objects.get(slug="kiut-cyber-competition")
        allocation_count = UniversityAllocation.objects.filter(event=event).count()
        allocation = UniversityAllocation.objects.get(event=event, university__short_name="KIUT")
        allocation.guest_limit = 99
        allocation.save(update_fields=["guest_limit"])
        event.description = "Owner-edited description"
        event.save(update_fields=["description"])

        output = self.run_command()

        self.assertEqual(University.objects.count(), 6)
        self.assertEqual(Event.objects.count(), 1)
        self.assertEqual(UniversityAllocation.objects.filter(event=event).count(), allocation_count)
        event.refresh_from_db()
        allocation.refresh_from_db()
        self.assertEqual(event.state, Event.State.REGISTRATION_OPEN)
        self.assertEqual(event.description, "Owner-edited description")
        self.assertEqual(allocation.guest_limit, 99)
        self.assertIn("0 created", output)
        self.assertIn("already existed (preserved)", output)

    def test_existing_conflicting_institution_is_not_overwritten(self):
        University.objects.create(
            name="Old KIUT Name",
            short_name="KIUT",
            type=University.Type.OTHER,
            active=False,
        )

        with self.assertRaises(CommandError):
            self.run_command()

        self.assertEqual(University.objects.count(), 1)
        kiut = University.objects.get(short_name="KIUT")
        self.assertEqual(kiut.name, "Old KIUT Name")
        self.assertFalse(kiut.active)
        self.assertEqual(Event.objects.count(), 0)

    def test_existing_conflicting_event_is_not_overwritten(self):
        self.run_command()
        event = Event.objects.get(slug="kiut-cyber-competition")
        event.description = "Owner-edited description"
        event.save(update_fields=["description"])
        event.registration_closes_at = timezone.now() + timedelta(days=5)
        event.save(update_fields=["registration_closes_at"])

        with self.assertRaises(CommandError):
            self.run_command()

        event.refresh_from_db()
        self.assertIsNotNone(event.registration_closes_at)
        self.assertEqual(event.description, "Owner-edited description")

    def test_explicit_registration_dates_are_still_supported(self):
        now = timezone.now()
        closes = (now + timedelta(days=2)).isoformat()
        self.run_command(
            registration_opens_at=(now - timedelta(hours=1)).isoformat(),
            registration_closes_at=closes,
        )

        event = Event.objects.get(slug="kiut-cyber-competition")
        self.assertEqual(event.state, Event.State.REGISTRATION_OPEN)
        self.assertTrue(event.registration_window_open())
        self.assertIsNotNone(event.registration_closes_at)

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

    def test_registration_window_without_closing_date_works_for_public_api(self):
        self.run_command()
        event = Event.objects.get(slug="kiut-cyber-competition")
        response = self.client.get(f"/api/v1/events/{event.slug}/registration-options/")
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertTrue(body["event"]["registration_open"])
        self.assertEqual(len(body["universities"]), 6)
        self.assertTrue(all(item["challenger"]["remaining"] == 5 for item in body["universities"]))
