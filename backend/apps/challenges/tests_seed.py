from collections import Counter

from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.challenges.categories import CATEGORY_DEFINITIONS, CATEGORY_NAMES, category_reference_for_event
from apps.challenges import services as challenge_services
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
        self.assertEqual(Challenge.objects.filter(event=self.event).count(), 50)
        self.assertEqual(len(CHALLENGES), 50)
        expected_counts = {
            "Web": 9,
            "Crypto": 7,
            "Pwn": 4,
            "Forensic": 18,
            "OSINT": 5,
            "Reversing": 6,
            "Blockchain": 1,
        }
        stored_challenges = list(Challenge.objects.filter(event=self.event).select_related("category"))
        self.assertEqual(
            Counter(item.category.name for item in stored_challenges),
            Counter(expected_counts),
        )
        self.assertEqual(set(item.category.name for item in stored_challenges), set(CATEGORY_NAMES) - {"Quantum"})
        categories = self.client.get("/api/v1/competition/challenge-categories/")
        self.assertEqual(categories.status_code, 200, categories.content)
        rows = categories.json()["results"]
        self.assertEqual([row["name"] for row in rows], CATEGORY_NAMES)
        self.assertEqual([row["slug"] for row in rows], [item["slug"] for item in CATEGORY_DEFINITIONS])
        quantum = next(row for row in rows if row["slug"] == "quantum")
        self.assertEqual(quantum["challenge_count"], 0)
        self.assertEqual(len({item.title for item in stored_challenges}), 50)
        self.assertEqual(len({item.slug for item in stored_challenges}), 50)
        ranges = {"EASY": (100, 200), "MEDIUM": (200, 350), "HARD": (350, 500), "INSANE": (500, 750)}
        for item in stored_challenges:
            low, high = ranges[item.difficulty]
            self.assertGreaterEqual(item.fixed_points, low)
            self.assertLessEqual(item.fixed_points, high)
            self.assertTrue(item.flag_hash)
            self.assertEqual(item.state, Challenge.State.PUBLISHED)
            self.assertIsNone(item.release_at)
            self.assertIsNotNone(item.first_blood_bonus_points)
            self.assertGreaterEqual(item.first_blood_bonus_points, 25)
            if item.slug not in {"base64-warm-up", "caesars-gate", "layers-of-welcome"}:
                self.assertTrue(item.attachments.filter(removed_at__isnull=True).exists(), item.slug)
            self.assertTrue(item.hints.filter(released=True).exists(), item.slug)
        self.assertGreater(len({item.fixed_points for item in stored_challenges}), 10)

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

    def test_create_only_preserves_existing_records_and_creates_missing_seed_challenges(self):
        call_command("seed_challenges", "--event", "seed-challenges", verbosity=0)
        existing = Challenge.objects.get(event=self.event, slug="base64-warm-up")
        existing.title = "Organizer edited title"
        existing.fixed_points = 999
        existing.state = Challenge.State.DISABLED
        existing.save(update_fields=["title", "fixed_points", "state", "updated_at"])
        Challenge.objects.filter(event=self.event, slug="layers-of-welcome").delete()
        custom = Challenge.objects.create(
            event=self.event,
            slug="organizer-custom-challenge",
            title="Organizer custom challenge",
            category=category_reference_for_event(self.event, "Web", create=True),
            difficulty=Challenge.Difficulty.EASY,
            state=Challenge.State.PUBLISHED,
            flag_hash=challenge_services.hash_flag("flag{custom}"),
        )

        call_command("seed_challenges", "--event", "seed-challenges", "--create-only", verbosity=0)
        call_command("seed_challenges", "--event", "seed-challenges", "--create-only", verbosity=0)

        existing.refresh_from_db()
        self.assertEqual(existing.title, "Organizer edited title")
        self.assertEqual(existing.fixed_points, 999)
        self.assertEqual(existing.state, Challenge.State.DISABLED)
        self.assertTrue(Challenge.objects.filter(event=self.event, slug="layers-of-welcome").exists())
        self.assertTrue(Challenge.objects.filter(pk=custom.pk, title="Organizer custom challenge").exists())
        self.assertEqual(Challenge.objects.filter(event=self.event).count(), 51)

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
        self.assertTrue(body["first_blood"])
        self.assertEqual(body["first_blood_bonus"], 25)
        self.assertEqual(body["points_awarded"], 125)
        self.assertGreaterEqual(body["total_score"], 125)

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
        self.assertEqual(mine["points"], 125)
        self.assertEqual(mine["solves"], 1)
        self.assertEqual(mine["first_bloods"], 1)
        self.assertIn("avatar_url", mine)
        solved = self.client.get(f"/api/v1/competition/challenges/{challenge.pk}/")
        self.assertTrue(solved.json()["solved"])
