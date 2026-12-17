import threading

from django.db import connections
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.registrations import services
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.universities.models import UniversityAllocation
from common.exceptions import ApiError


class ConcurrentSlotAllocationTests(Phase2TestMixin, TransactionTestCase):
    """Two threads race for the last competitor seat.

    The conditional UPDATE on the allocation row must let exactly one succeed.
    """

    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(slug="concurrent-event")
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        allocation.competitor_limit = 1
        allocation.guest_limit = 0
        allocation.save(update_fields=["competitor_limit", "guest_limit"])
        self.users = [
            self.make_participant(
                "race-one@example.ac.tz",
                university=self.kiut,
                registration_number="KIUT/RACE1",
                with_password=False,
            ),
            self.make_participant(
                "race-two@example.ac.tz",
                university=self.kiut,
                registration_number="KIUT/RACE2",
                with_password=False,
            ),
        ]

    def test_two_simultaneous_applications_cannot_exceed_capacity(self):
        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def attempt(user_id: int):
            try:
                barrier.wait(timeout=10)
                user = User.objects.get(pk=user_id)
                services.submit_application(user, "concurrent-event")
                result = "SUCCESS"
            except ApiError as exc:
                result = exc.code
            except Exception as exc:  # pragma: no cover - surfaced in assertion below
                result = f"ERROR:{type(exc).__name__}:{exc}"
            finally:
                connections.close_all()
            with lock:
                outcomes.append(result)

        threads = [threading.Thread(target=attempt, args=(user.pk,)) for user in self.users]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
            self.assertFalse(thread.is_alive(), "Concurrent application thread did not finish.")

        self.assertEqual(outcomes.count("SUCCESS"), 1, outcomes)
        failure = [item for item in outcomes if item != "SUCCESS"][0]
        self.assertIn(failure, ("COMPETITOR_CAPACITY_FULL", "ALL_CAPACITY_FULL"), outcomes)

        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        self.assertEqual(allocation.competitor_reserved, 1)
        self.assertLessEqual(allocation.competitor_reserved, allocation.competitor_limit)
        self.assertEqual(
            Registration.objects.filter(
                event=self.event,
                status__in=[
                    RegistrationStatus.SLOT_RESERVED,
                    RegistrationStatus.UNDER_REVIEW,
                    RegistrationStatus.APPROVED,
                ],
            ).count(),
            1,
        )
        self.event.refresh_from_db()
        self.assertEqual(self.event.competitor_reserved, 1)
