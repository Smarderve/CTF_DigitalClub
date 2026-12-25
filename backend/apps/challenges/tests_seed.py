from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.challenges.management.commands.seed_challenges import CHALLENGES
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin


@override_settings(DJANGO_SECURE_COOKIES=False)
class SeededChallengeFlowTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="seed-challenges")
        self.user = self.make_participant(
            "seedplayer@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/SEED",
        )
        self.user.username = "seedplayer"
        self.user.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.user,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/SEED",
            registration_number_normalized="REG/SEED",
        )
        self.client = self.participant_client(self.user)

    def test_seed_is_idempotent_uses_approved_categories_and_hides_flags(self):
        call_command("seed_challenges", "--event", "seed-challenges", verbosity=0)
        call_command("seed_challenges", "--event", "seed-challenges", verbosity=0)
        self.assertEqual(Challenge.objects.filter(event=self.event).count(), len(CHALLENGES))
        allowed = {
            "Web Exploitation",
            "Cryptography",
            "Digital Forensics",
            "Reverse Engineering",
            "Binary Exploitation",
            "OSINT",
            "Steganography",
            "Linux / System",
            "Networking",
            "Miscellaneous",
        }
        categories = set(Challenge.objects.filter(event=self.event).values_list("category", flat=True))
        self.assertTrue(categories.issubset(allowed), categories)

        # Public metadata and competitor detail never contain flags or hashes.
        metadata = APIClient()
        meta_response = metadata.get("/api/v1/events/seed-challenges/challenges/")
        self.assertEqual(meta_response.status_code, 200)
        listing = self.client.get("/api/v1/competition/challenges/")
        self.assertEqual(listing.status_code, 200, listing.content)
        challenges = listing.json()["challenges"]
        self.assertEqual(len(challenges), len(CHALLENGES))
        for challenge in challenges:
            detail = self.client.get(f"/api/v1/competition/challenges/{challenge['id']}/")
            self.assertEqual(detail.status_code, 200)
            dumped = detail.content.decode()
            self.assertNotIn("flag_hash", dumped)
            self.assertEqual(challenge["solved"], False)
        stored = Challenge.objects.get(event=self.event, slug="base64-warm-up")
        self.assertNotIn("flag{base64_is_not_encryption}", stored.flag_hash)
        self.assertTrue(stored.flag_hash)

    def test_seeded_flag_submission_updates_score_leaderboard_and_blocks_duplicate(self):
        call_command("seed_challenges", "--event", "seed-challenges", verbosity=0)
        challenge = Challenge.objects.get(event=self.event, slug="layers-of-welcome")
        wrong = self.api_post(
            self.client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "flag{not_the_answer}"},
        )
        self.assertEqual(wrong.status_code, 200, wrong.content)
        self.assertFalse(wrong.json()["correct"])
        self.assertEqual(wrong.json()["points_awarded"], 0)

        correct = self.api_post(
            self.client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "  FLAG{ROT13_IS_NOT_ENCRYPTION}  "},
        )
        self.assertEqual(correct.status_code, 200, correct.content)
        body = correct.json()
        self.assertTrue(body["correct"])
        self.assertFalse(body["duplicate"])
        self.assertEqual(body["points_awarded"], 50)
        self.assertGreaterEqual(body["total_score"], 50)

        # A second submission by the same user is a duplicate and awards zero.
        again = self.api_post(
            self.client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "flag{rot13_is_not_encryption}"},
        )
        self.assertEqual(again.status_code, 200)
        self.assertTrue(again.json()["duplicate"])
        self.assertEqual(again.json()["points_awarded"], 0)

        leaderboard = self.client.get("/api/v1/competition/leaderboard/")
        self.assertEqual(leaderboard.status_code, 200)
        rows = leaderboard.json()["leaderboard"]["results"]
        mine = next(row for row in rows if row["username"] == "seedplayer")
        self.assertEqual(mine["points"], 50)
        self.assertEqual(mine["solves"], 1)
        self.assertIn("avatar_url", mine)
        solved = self.client.get(f"/api/v1/competition/challenges/{challenge.pk}/")
        self.assertTrue(solved.json()["solved"])
