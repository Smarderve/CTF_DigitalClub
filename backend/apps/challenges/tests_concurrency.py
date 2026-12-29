import threading

from django.core.management import call_command
from django.db import connections
from django.utils import timezone
from django.test import TransactionTestCase

from apps.accounts.models import User
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring import services as scoring
from apps.scoring.models import ScoreLedger
from apps.submissions import services as submission_services
from apps.submissions.models import Solve, Submission


class ConcurrentFlagSubmissionTests(Phase2TestMixin, TransactionTestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="concurrent-flags")
        self.user = self.make_participant(
            "racer@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/RACE",
        )
        self.user.username = "racer"
        self.user.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.user,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/RACE",
            registration_number_normalized="REG/RACE",
        )
        call_command("seed_challenges", "--event", "concurrent-flags", verbosity=0)
        self.challenge = Challenge.objects.get(event=self.event, slug="layers-of-welcome")


    def test_two_simultaneous_correct_submissions_award_points_once(self):
        # In the new model, flag submission requires a started attempt.
        # This test uses the existing submission lock and unique constraints to protect
        # the First Blood race. It starts the challenge once outside the threads so both
        # threads can submit the same already-started challenge.
        from apps.challenges.services import start_challenge_attempt as _start
        _start(self.user, self.challenge)

        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def attempt():
            try:
                barrier.wait(timeout=10)
                user = User.objects.get(pk=self.user.pk)
                response = submission_services.submit_flag(
                    user,
                    challenge_id=self.challenge.pk,
                    flag="flag{rot13_is_not_encryption}",
                )
                result = response["result"]
            except Exception as exc:  # pragma: no cover - surfaced in assertion below
                result = f"ERROR:{type(exc).__name__}:{exc}"
            finally:
                connections.close_all()
            with lock:
                outcomes.append(result)

        threads = [threading.Thread(target=attempt) for _ in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
            self.assertFalse(thread.is_alive(), "Concurrent submission thread did not finish.")

        self.assertEqual(outcomes.count("CORRECT"), 1, outcomes)
        # Because the start happened once and both threads submit the same started
        # challenge, the second correct submission is recorded as a duplicate solve
        # after the first one wins the First Blood race.
        self.assertTrue(outcomes.count("DUPLICATE") >= 1, outcomes)
        self.assertEqual(Solve.objects.filter(challenge=self.challenge, user=self.user).count(), 1)
        self.assertEqual(ScoreLedger.objects.filter(event=self.event, user=self.user).count(), 2)
        self.assertEqual(scoring.ledger_total(self.event.pk, self.user.pk), 125)
        self.assertEqual(
            Submission.objects.filter(challenge=self.challenge, user=self.user, result="CORRECT").count(), 1
        )
        self.challenge.refresh_from_db()
        self.assertEqual(self.challenge.solve_count, 1)
