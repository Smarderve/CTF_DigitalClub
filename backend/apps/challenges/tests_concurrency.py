import threading

from django.core.management import call_command
from django.db import connections
from django.utils import timezone
from django.test import TransactionTestCase

from apps.accounts.models import User
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.notifications.models import Notification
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

    def test_two_simultaneous_solvers_get_one_first_blood_and_no_duplicate_announcements(self):
        from apps.challenges.services import start_challenge_attempt as _start

        self.allocate(self.event, self.kiut, competitor_limit=10, guest_limit=0)
        rival = self.make_participant(
            "rival@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/RIVAL",
        )
        rival.username = "rival"
        rival.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=rival,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/RIVAL",
            registration_number_normalized="REG/RIVAL",
        )
        _start(self.user, self.challenge)
        _start(rival, self.challenge)

        barrier = threading.Barrier(2)
        outcomes: list[tuple[str, bool]] = []
        lock = threading.Lock()

        def attempt(user_id):
            try:
                barrier.wait(timeout=10)
                user = User.objects.get(pk=user_id)
                response = submission_services.submit_flag(
                    user,
                    challenge_id=self.challenge.pk,
                    flag="flag{rot13_is_not_encryption}",
                )
                result = (response["result"], bool(response.get("first_blood")))
            except Exception as exc:  # pragma: no cover - surfaced in assertion below
                result = (f"ERROR:{type(exc).__name__}:{exc}", False)
            finally:
                connections.close_all()
            with lock:
                outcomes.append(result)

        threads = [threading.Thread(target=attempt, args=(uid,)) for uid in (self.user.pk, rival.pk)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
            self.assertFalse(thread.is_alive(), "Concurrent submission thread did not finish.")

        self.assertEqual([item[0] for item in outcomes], ["CORRECT", "CORRECT"], outcomes)
        self.assertEqual(sum(1 for item in outcomes if item[1]), 1, outcomes)
        self.assertEqual(Solve.objects.filter(challenge=self.challenge, is_first_blood=True).count(), 1)
        live_rows = [
            row
            for row in Notification.objects.filter(
                event=self.event, kind__in=["FIRST_BLOOD_ANNOUNCEMENT", "CHALLENGE_SOLVED"]
            )
            if (row.data or {}).get("live_activity")
        ]
        # Each solver receives one announcement about the other: First Blood for
        # the loser, the normal solve for the winner.
        self.assertEqual(sum(1 for row in live_rows if row.kind == "FIRST_BLOOD_ANNOUNCEMENT"), 1)
        self.assertEqual(sum(1 for row in live_rows if row.kind == "CHALLENGE_SOLVED"), 1)
        # The existing winner confirmation is created once and is not a live toast.
        self.assertEqual(Notification.objects.filter(event=self.event, kind="FIRST_BLOOD").count(), 1)
        self.assertEqual(
            Notification.objects.filter(event=self.event, kind="SOLVE_MILESTONE").count(),
            0,
        )
