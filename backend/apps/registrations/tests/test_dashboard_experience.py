from datetime import timedelta

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.announcements.models import Announcement
from apps.challenges import services as challenge_services
from apps.challenges.categories import category_reference_for_event
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.submissions.models import Solve


@override_settings(DJANGO_SECURE_COOKIES=False)
class DashboardExperienceTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="arena-event")
        self.event.starts_at = timezone.now() - timedelta(hours=1)
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.first_blood_bonus_points = 25
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.player = self.make_approved("arena@example.ac.tz", "arena_player", "REG/ARENA/001")
        self.guest = self.make_participant(
            "arena-guest@example.ac.tz", category="GUEST", university=self.kiut, registration_number=""
        )
        self.guest.username = "arena_guest"
        self.guest.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.guest,
            university=self.kiut,
            audience="GUEST",
            status=RegistrationStatus.APPROVED,
        )
        self.client = self.participant_client(self.player)

    def make_approved(self, email, username, reg_no):
        user = self.make_participant(email, category="COMPETITOR", university=self.kiut, registration_number=reg_no)
        user.username = username
        user.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=user,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number=reg_no,
            registration_number_normalized=reg_no,
        )
        return user

    def make_challenge(self, *, title, category="Web", difficulty="EASY", flag, points=100, published_at=None):
        challenge = Challenge.objects.create(
            event=self.event,
            title=title,
            slug=title.lower().replace(" ", "-"),
            description=f"Description for {title}",
            category=category_reference_for_event(self.event, category, create=True),
            difficulty=difficulty,
            points_mode=Challenge.PointsMode.FIXED,
            fixed_points=points,
            state=Challenge.State.PUBLISHED,
            flag_hash=challenge_services.hash_flag(flag),
        )
        if published_at is not None:
            Challenge.objects.filter(pk=challenge.pk).update(created_at=published_at)
            challenge.refresh_from_db()
        return challenge

    def dashboard(self, client=None):
        response = (client or self.client).get("/api/v1/dashboard/")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def submit(self, challenge, flag):
        return self.api_post(
            self.client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": flag},
        )

    def test_zero_solve_player_gets_real_empty_progression_and_catalogue(self):
        older = self.make_challenge(title="Older Web", flag="flag{older}", published_at=timezone.now() - timedelta(days=2))
        newer = self.make_challenge(
            title="Newer Crypto",
            category="Crypto",
            difficulty="MEDIUM",
            flag="flag{newer}",
            published_at=timezone.now() - timedelta(hours=2),
        )
        data = self.dashboard()
        performance = data["performance"]
        self.assertIsNotNone(performance)
        self.assertEqual(performance["score"], 0)
        self.assertEqual(performance["solved"], 0)
        self.assertEqual(performance["released"], 2)
        self.assertEqual(performance["attempts"], 0)
        self.assertEqual(performance["first_bloods"], 0)
        self.assertEqual(performance["position"], 1)
        self.assertTrue(performance["position_available"])
        self.assertIsNone(performance["position_reason"])
        progression = performance["progression"]
        self.assertEqual(progression["xp"], 0)
        self.assertEqual(progression["level"], 1)
        self.assertEqual(progression["tier"]["key"], "initiate")
        self.assertEqual(progression["level_xp"], 0)
        self.assertEqual(progression["level_xp_required"], 100)
        self.assertEqual(progression["next_tier"]["key"], "analyst")
        self.assertEqual(progression["next_tier"]["min_xp"], 300)
        self.assertEqual(progression["next_tier"]["xp_remaining"], 300)
        self.assertEqual(data["activity"], [])
        self.assertEqual([item["id"] for item in data["new_challenges"]], [newer.pk, older.pk])
        self.assertTrue(all(item["is_new"] for item in data["new_challenges"]))
        self.assertEqual({item["id"] for item in data["recommended_challenges"]}, {older.pk, newer.pk})
        self.assertTrue(all(not item["solved"] for item in data["recommended_challenges"]))
        self.assertTrue(all(item["recommendation_reason"] for item in data["recommended_challenges"]))
        self.assertEqual(performance["insights"]["difficulties"][0]["solved"], 0)

    def test_submission_attempts_solves_first_blood_activity_and_recommendations(self):
        web = self.make_challenge(title="Web One", flag="flag{web}")
        crypto = self.make_challenge(title="Crypto One", category="Crypto", flag="flag{crypto}")
        third = self.make_challenge(title="Web Two", flag="flag{web2}")

        wrong = self.submit(web, "flag{wrong}")
        self.assertEqual(wrong.status_code, 200, wrong.content)
        self.assertFalse(wrong.json()["correct"])
        solved = self.submit(web, "flag{web}")
        self.assertEqual(solved.status_code, 200, solved.content)
        self.assertTrue(solved.json()["correct"])
        self.assertTrue(solved.json()["first_blood"])
        duplicate = self.submit(web, "flag{web}")
        self.assertEqual(duplicate.status_code, 200, duplicate.content)
        self.assertTrue(duplicate.json()["duplicate"])

        data = self.dashboard()
        performance = data["performance"]
        self.assertEqual(performance["score"], 125)
        self.assertEqual(performance["solved"], 1)
        self.assertEqual(performance["attempts"], 3)
        self.assertEqual(performance["correct_submissions"], 1)
        self.assertEqual(performance["incorrect_submissions"], 1)
        self.assertEqual(performance["duplicate_submissions"], 1)
        self.assertEqual(performance["first_bloods"], 1)
        self.assertEqual(performance["progression"]["xp"], 100)
        self.assertEqual(performance["progression"]["level"], 2)
        self.assertEqual(performance["progression"]["level_xp"], 0)
        self.assertEqual(performance["progression"]["tier"]["key"], "initiate")
        self.assertEqual(performance["position"], 1)
        self.assertEqual(performance["insights"]["first_blood_history"][0]["challenge"]["id"], web.pk)
        recommended_ids = {item["id"] for item in data["recommended_challenges"]}
        self.assertNotIn(web.pk, recommended_ids)
        self.assertIn(crypto.pk, recommended_ids)
        self.assertIn(third.pk, recommended_ids)
        activity_types = [item["type"] for item in data["activity"]]
        self.assertIn("FIRST_BLOOD", activity_types)
        self.assertIn("ATTEMPT", activity_types)
        self.assertIn("ACHIEVEMENT", activity_types)
        self.assertTrue(any(item["points"] == 100 for item in data["activity"]))
        self.assertEqual(data["new_challenges"][0]["id"], third.pk)

    def test_progression_formula_is_difficulty_aware_and_ranks_follow_level(self):
        scholar = self.make_approved("scholar@example.ac.tz", "scholar", "REG/ARENA/002")
        scholar_client = self.participant_client(scholar)
        for index in range(5):
            for difficulty in ("EASY", "MEDIUM", "HARD", "INSANE", "EXPERT"):
                challenge = self.make_challenge(
                    title=f"{difficulty} {index}",
                    category="Crypto",
                    difficulty=difficulty,
                    flag=f"flag{{{difficulty.lower()}{index}}}",
                )
                solved = self.api_post(
                    scholar_client,
                    "/api/v1/competition/submissions/",
                    {"challenge_id": challenge.pk, "flag": f"flag{{{difficulty.lower()}{index}}}"},
                )
                self.assertEqual(solved.status_code, 200, solved.content)
                self.assertTrue(solved.json()["correct"], solved.content)
        data = self.dashboard(scholar_client)
        progression = data["performance"]["progression"]
        self.assertEqual(progression["xp"], 5 * (100 + 175 + 275 + 350 + 400))
        self.assertEqual(progression["level"], 20)
        self.assertEqual(progression["tier"]["key"], "elite")
        self.assertEqual(progression["tier"]["min_xp"], 5000)
        self.assertEqual(progression["level_xp"], 6500 - progression["level_start_xp"])
        self.assertEqual(progression["next_tier"]["key"], "master")
        self.assertEqual(progression["next_tier"]["min_xp"], 8000)
        self.assertEqual(progression["next_tier"]["xp_remaining"], 1500)
        self.assertEqual(data["performance"]["solved"], 25)
        self.assertGreater(progression["level_progress_pct"], 0)
        self.assertLessEqual(progression["level_progress_pct"], 100)

    def test_published_time_uses_admin_publication_record(self):
        draft_time = timezone.now() - timedelta(days=5)
        challenge = self.make_challenge(title="Late Publish", flag="flag{late}", published_at=draft_time)
        publication_time = timezone.now() - timedelta(minutes=8)
        Announcement.objects.create(
            event=self.event,
            title="New Challenge Available",
            body="A new challenge is live.",
            category=Announcement.Category.CHALLENGES,
            audience=Announcement.Audience.COMPETITORS,
            source=Announcement.Source.SYSTEM,
            status=Announcement.Status.PUBLISHED,
            dedupe_key=f"challenge-published:{challenge.pk}",
            published_at=publication_time,
        )
        data = self.dashboard()
        row = next(item for item in data["new_challenges"] if item["id"] == challenge.pk)
        self.assertEqual(row["published_at"], publication_time.isoformat())
        self.assertTrue(row["is_new"])

    def test_frozen_and_hidden_keep_private_stats_but_hide_public_position(self):
        challenge = self.make_challenge(title="Private Progress", flag="flag{private}")
        self.make_challenge(title="Still Open", category="Crypto", flag="flag{open}")
        self.submit(challenge, "flag{private}")

        self.player.public_listing_opt_out = True
        self.player.save(update_fields=["public_listing_opt_out"])
        hidden = self.dashboard()
        self.assertIsNone(hidden["performance"]["position"])
        self.assertFalse(hidden["performance"]["position_available"])
        self.assertEqual(hidden["performance"]["position_reason"], "HIDDEN")
        self.assertEqual(hidden["performance"]["score"], 125)
        self.assertEqual(hidden["performance"]["solved"], 1)
        self.assertEqual(hidden["performance"]["progression"]["xp"], 100)

        self.player.public_listing_opt_out = False
        self.player.save(update_fields=["public_listing_opt_out"])
        self.event.scoreboard_freeze_enabled = True
        self.event.save(update_fields=["scoreboard_freeze_enabled"])
        frozen = self.dashboard()
        self.assertEqual(frozen["leaderboard"]["results"], [])
        self.assertTrue(frozen["leaderboard"]["frozen"])
        self.assertIsNone(frozen["performance"]["position"])
        self.assertEqual(frozen["performance"]["position_reason"], "FROZEN")
        self.assertEqual(frozen["performance"]["score"], 125)
        self.assertEqual(frozen["performance"]["solved"], 1)
        self.assertEqual(frozen["performance"]["attempts"], 1)
        self.assertEqual(frozen["performance"]["progression"]["xp"], 100)
        self.assertTrue(frozen["activity"])
        self.assertTrue(frozen["recommended_challenges"])

    def test_guest_dashboard_never_receives_personal_or_challenge_data(self):
        self.make_challenge(title="Protected Challenge", flag="flag{protected}")
        data = self.dashboard(self.participant_client(self.guest))
        self.assertEqual(data["role"], "GUEST")
        self.assertNotIn("challenges", data)
        self.assertNotIn("solve_history", data)
        self.assertNotIn("certificate", data)
        self.assertNotIn("performance", data)
        self.assertNotIn("recommended_challenges", data)
        self.assertNotIn("new_challenges", data)
        self.assertNotIn("activity", data)
        self.assertEqual(data["announcements"], [])
