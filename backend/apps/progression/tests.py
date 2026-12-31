import threading
from datetime import timedelta

from django.db import IntegrityError, connections, transaction
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.audit.models import AuditLog
from apps.challenges import services as challenge_services
from apps.challenges.categories import category_reference_for_event
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.notifications.models import Notification
from apps.progression import services
from apps.progression.models import ProgressAward
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring import services as scoring_services
from apps.scoring.models import ScoreLedger
from apps.submissions import services as submission_services
from apps.submissions.models import Solve


@override_settings(DJANGO_SECURE_COOKIES=False)
class ProgressionTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="progression-event", first_blood_bonus_points=25)
        self.event.starts_at = timezone.now() - timedelta(hours=1)
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.player = self.make_approved("progress-player@example.ac.tz", "progress_player", "REG/PROG/001")
        self.client = self.participant_client(self.player)
        self.guest = self.make_participant(
            "progress-guest@example.ac.tz", category="GUEST", university=self.kiut, registration_number=""
        )
        self.guest.username = "progress_guest"
        self.guest.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.guest,
            university=self.kiut,
            audience="GUEST",
            status=RegistrationStatus.APPROVED,
        )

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

    def make_challenge(self, *, title, difficulty="EASY", points=100, flag, category="Web"):
        return Challenge.objects.create(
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

    def submit(self, client, challenge, flag):
        return self.api_post(
            client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": flag},
        )

    def dashboard(self, client):
        response = client.get("/api/v1/dashboard/")
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_easy_medium_awards_notifications_and_competition_points_stay_separate(self):
        easy = self.make_challenge(title="Easy One", points=100, flag="flag{easy}")
        medium = self.make_challenge(title="Medium One", difficulty="MEDIUM", points=200, flag="flag{medium}")

        first = self.submit(self.client, easy, "flag{easy}")
        self.assertEqual(first.status_code, 200, first.content)
        body = first.json()
        self.assertTrue(body["correct"])
        self.assertEqual(body["base_points"], 100)
        self.assertEqual(body["first_blood_bonus"], 25)
        self.assertEqual(body["points_awarded"], 125)
        self.assertEqual(body["total_score"], 125)
        self.assertEqual(body["progression_xp_awarded"], 100)
        self.assertEqual(body["progression"]["xp"], 100)
        self.assertEqual(body["progression"]["level"], 2)
        self.assertEqual(body["progression"]["tier"]["key"], "initiate")
        award = ProgressAward.objects.get(challenge=easy, user=self.player)
        self.assertEqual(award.xp_awarded, 100)
        self.assertEqual(award.difficulty_at_solve, "EASY")
        self.assertEqual(award.solve.challenge_id, easy.pk)
        self.assertEqual(award.reason, services.REASON_SOLVE)

        second = self.submit(self.client, medium, "flag{medium}")
        self.assertEqual(second.status_code, 200, second.content)
        second_body = second.json()
        self.assertEqual(second_body["base_points"], 200)
        self.assertEqual(second_body["first_blood_bonus"], 25)
        self.assertEqual(second_body["points_awarded"], 225)
        self.assertEqual(second_body["progression_xp_awarded"], 175)
        self.assertEqual(second_body["progression"]["xp"], 275)
        self.assertEqual(second_body["progression"]["level"], 3)
        self.assertEqual(second_body["progression"]["tier"]["key"], "initiate")

        self.assertEqual(scoring_services.ledger_total(self.event.pk, self.player.pk), 350)
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 275)
        kinds = set(
            Notification.objects.filter(user=self.player, category=Notification.Category.PROGRESSION).values_list(
                "kind", flat=True
            )
        )
        self.assertIn(Notification.Kind.FIRST_BLOOD, kinds)
        self.assertIn(Notification.Kind.PROGRESSION_LEVEL_UP, kinds)
        self.assertIn(Notification.Kind.ACHIEVEMENT_UNLOCKED, kinds)

    def test_incorrect_and_duplicate_submissions_never_award_extra_xp(self):
        easy = self.make_challenge(title="Duplicate Guard", flag="flag{duplicate}")
        wrong = self.submit(self.client, easy, "flag{wrong}")
        self.assertEqual(wrong.status_code, 200, wrong.content)
        self.assertFalse(wrong.json()["correct"])
        self.assertEqual(ProgressAward.objects.filter(user=self.player).count(), 0)

        correct = self.submit(self.client, easy, "flag{duplicate}")
        self.assertTrue(correct.json()["correct"])
        self.assertEqual(ProgressAward.objects.filter(user=self.player).count(), 1)
        duplicate = self.submit(self.client, easy, "flag{duplicate}")
        self.assertTrue(duplicate.json()["duplicate"])
        self.assertNotIn("progression_xp_awarded", duplicate.json())
        self.assertEqual(ProgressAward.objects.filter(user=self.player).count(), 1)

        solve = Solve.objects.get(challenge=easy, user=self.player)
        retry = services.award_for_solve(solve)
        self.assertFalse(retry["awarded"])
        self.assertEqual(retry["xp_awarded"], 0)
        self.assertEqual(ProgressAward.objects.filter(user=self.player).count(), 1)
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 100)

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                ProgressAward.objects.create(
                    user=self.player,
                    event=self.event,
                    challenge=easy,
                    solve=None,
                    xp_awarded=100,
                    difficulty_at_solve="EASY",
                    reason="unsafe duplicate",
                )

    def test_first_blood_is_awarded_once_and_competition_bonus_is_unchanged(self):
        player2 = self.make_approved("progress-two@example.ac.tz", "progress_two", "REG/PROG/002")
        client2 = self.participant_client(player2)
        easy = self.make_challenge(title="Blood Race", points=100, flag="flag{blood}")

        first = self.submit(self.client, easy, "flag{blood}").json()
        second = self.submit(client2, easy, "flag{blood}").json()
        self.assertTrue(first["first_blood"])
        self.assertEqual(first["first_blood_bonus"], 25)
        self.assertEqual(first["points_awarded"], 125)
        self.assertFalse(second["first_blood"])
        self.assertEqual(second["first_blood_bonus"], 0)
        self.assertEqual(second["points_awarded"], 100)

        self.assertEqual(Solve.objects.filter(challenge=easy, is_first_blood=True).count(), 1)
        self.assertEqual(ScoreLedger.objects.filter(challenge=easy, entry_type=ScoreLedger.EntryType.FIRST_BLOOD).count(), 1)
        self.assertEqual(ScoreLedger.objects.get(challenge=easy, entry_type=ScoreLedger.EntryType.FIRST_BLOOD).points, 25)
        self.assertEqual(ProgressAward.objects.get(user=self.player, challenge=easy).xp_awarded, 100)
        self.assertEqual(ProgressAward.objects.get(user=player2, challenge=easy).xp_awarded, 100)
        self.assertEqual(services.ledger_total(self.event.pk, player2.pk), 100)
        self.assertEqual(
            Notification.objects.filter(kind=Notification.Kind.FIRST_BLOOD, event=self.event).count(), 1
        )
        self.assertEqual(
            Notification.objects.get(kind=Notification.Kind.FIRST_BLOOD).user_id,
            self.player.pk,
        )

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Solve.objects.create(
                    event=self.event,
                    challenge=easy,
                    user=player2,
                    awarded_points=100,
                    scoring_mode="FIXED",
                    scoring_context={},
                    is_first_blood=True,
                )

    def test_level_and_tier_advance_at_exact_thresholds_and_are_configurable(self):
        self.assertEqual(services.level_requirement(1), 100)
        self.assertEqual(services.level_requirement(2), 125)
        self.assertEqual(services.level_requirement(3), 150)
        self.assertEqual(services.level_requirement(4), 175)
        self.assertEqual(services.cumulative_xp_for_level(1), 0)
        self.assertEqual(services.cumulative_xp_for_level(2), 100)
        self.assertEqual(services.cumulative_xp_for_level(3), 225)
        self.assertEqual(services.cumulative_xp_for_level(4), 375)

        self.assertEqual(services.level_for_xp(99), 1)
        self.assertEqual(services.level_for_xp(100), 2)
        self.assertEqual(services.level_for_xp(224), 2)
        self.assertEqual(services.level_for_xp(225), 3)
        self.assertEqual(services.level_for_xp(375), 4)
        exact_level = services.progression_from_xp(225)
        self.assertEqual(exact_level["level"], 3)
        self.assertEqual(exact_level["level_xp"], 0)
        self.assertEqual(exact_level["level_xp_required"], 150)
        self.assertEqual(exact_level["tier"]["key"], "initiate")

        self.assertEqual(services.tier_for_xp(0)["key"], "initiate")
        self.assertEqual(services.tier_for_xp(299)["key"], "initiate")
        self.assertEqual(services.tier_for_xp(300)["key"], "analyst")
        self.assertEqual(services.tier_for_xp(899)["key"], "analyst")
        self.assertEqual(services.tier_for_xp(900)["key"], "operator")
        self.assertEqual(services.tier_for_xp(1800)["key"], "specialist")
        self.assertEqual(services.tier_for_xp(3000)["key"], "expert")
        self.assertEqual(services.tier_for_xp(5000)["key"], "elite")
        self.assertEqual(services.tier_for_xp(8000)["key"], "master")
        self.assertEqual(services.tier_for_xp(12000)["key"], "grandmaster")
        at_299 = services.progression_from_xp(299)
        self.assertEqual(at_299["next_tier"]["key"], "analyst")
        self.assertEqual(at_299["next_tier"]["xp_remaining"], 1)

        self.assertEqual(services.xp_for_difficulty("EASY"), 100)
        self.assertEqual(services.xp_for_difficulty("MEDIUM"), 175)
        self.assertEqual(services.xp_for_difficulty("HARD"), 275)
        self.assertEqual(services.xp_for_difficulty("INSANE"), 350)
        self.assertEqual(services.xp_for_difficulty("EXPERT"), 400)

        scorer = self.make_admin("progression-admin@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        admin_client = self.admin_client(scorer)
        easy = self.make_challenge(title="Threshold Solve", flag="flag{threshold}")
        self.submit(self.client, easy, "flag{threshold}")
        correction = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 200, "reason": "Exact tier threshold"},
        )
        self.assertEqual(correction.status_code, 201, correction.content)
        progression = correction.json()["progression"]
        self.assertEqual(progression["xp"], 300)
        self.assertEqual(progression["tier"]["key"], "analyst")
        self.assertEqual(progression["level"], 3)

        with override_settings(
            PROGRESSION_LEVEL_BASE_XP=50,
            PROGRESSION_LEVEL_STEP_XP=10,
            PROGRESSION_XP_BY_DIFFICULTY={"EASY": 50},
            PROGRESSION_TIERS=[
                {"key": "initiate", "label": "Initiate", "min_xp": 0, "description": ""},
                {"key": "analyst", "label": "Analyst", "min_xp": 50, "description": ""},
            ],
        ):
            configured = services.progression_from_xp(50)
            self.assertEqual(configured["level"], 2)
            self.assertEqual(configured["tier"]["key"], "analyst")
            self.assertEqual(services.xp_for_difficulty("EASY"), 50)

    def test_competition_rank_and_progression_tier_are_independent(self):
        player2 = self.make_approved("progress-low@example.ac.tz", "progress_low", "REG/PROG/003")
        client2 = self.participant_client(player2)
        easy = self.make_challenge(title="Low Score Hard XP", difficulty="EASY", points=100, flag="flag{low}")
        hard = self.make_challenge(title="Top Score", difficulty="HARD", points=500, flag="flag{top}")

        low = self.submit(self.client, easy, "flag{low}").json()
        self.assertEqual(low["points_awarded"], 125)
        top = self.submit(client2, hard, "flag{top}").json()
        self.assertEqual(top["points_awarded"], 525)

        board = scoring_services.leaderboard(self.event, public=True)
        self.assertEqual([(row["username"], row["rank"], row["points"]) for row in board], [
            ("progress_low", 1, 525),
            ("progress_player", 2, 125),
        ])
        self.assertEqual(services.progression_payload(self.event.pk, player2.pk)["tier"]["key"], "initiate")

        scorer = self.make_admin("independence-admin@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        admin_client = self.admin_client(scorer)
        correction = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 8000, "reason": "Progression-only test"},
        )
        self.assertEqual(correction.status_code, 201, correction.content)
        self.assertEqual(correction.json()["progression"]["tier"]["key"], "master")
        self.assertEqual(correction.json()["progression"]["xp"], 8100)

        # Large progression XP does not change the competition score or order.
        self.assertEqual(scoring_services.ledger_total(self.event.pk, self.player.pk), 125)
        board = scoring_services.leaderboard(self.event, public=True)
        self.assertEqual([row["username"] for row in board], ["progress_low", "progress_player"])
        self.assertEqual(board[1]["points"], 125)
        self.assertEqual(services.progression_payload(self.event.pk, player2.pk)["tier"]["key"], "initiate")

    def test_equal_scores_keep_existing_tie_breaking_rules(self):
        player2 = self.make_approved("tie-two@example.ac.tz", "tie_two", "REG/PROG/004")
        client2 = self.participant_client(player2)
        self.event.first_blood_bonus_points = 0
        self.event.save(update_fields=["first_blood_bonus_points"])
        first = self.make_challenge(title="Tie First", points=100, flag="flag{tie1}")
        second = self.make_challenge(title="Tie Second", points=100, flag="flag{tie2}")
        self.submit(self.client, first, "flag{tie1}")
        self.submit(client2, second, "flag{tie2}")
        earlier = timezone.now() - timedelta(minutes=10)
        later = timezone.now() - timedelta(minutes=5)
        ScoreLedger.objects.filter(user=self.player).update(created_at=earlier)
        ScoreLedger.objects.filter(user=player2).update(created_at=later)
        scorer = self.make_admin("tie-admin@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        admin_client = self.admin_client(scorer)
        self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": player2.pk, "xp": 500, "reason": "Tie break independence"},
        )
        board = scoring_services.leaderboard(self.event, public=True)
        self.assertEqual([row["username"] for row in board], ["progress_player", "tie_two"])
        self.assertEqual([row["points"] for row in board], [100, 100])
        # tie_two has more progression XP but a lower competition rank.
        self.assertGreater(
            services.progression_payload(self.event.pk, player2.pk)["xp"],
            services.progression_payload(self.event.pk, self.player.pk)["xp"],
        )

    def test_frozen_standings_keep_progression_and_profile_achievements(self):
        easy = self.make_challenge(title="Frozen Progress", points=100, flag="flag{frozen}")
        self.submit(self.client, easy, "flag{frozen}")
        self.event.scoreboard_freeze_enabled = True
        self.event.save(update_fields=["scoreboard_freeze_enabled"])

        data = self.dashboard(self.client)
        performance = data["performance"]
        self.assertIsNone(performance["position"])
        self.assertEqual(performance["position_reason"], "FROZEN")
        self.assertEqual(performance["score"], 125)
        self.assertEqual(performance["progression"]["xp"], 100)
        self.assertEqual(performance["progression"]["level"], 2)
        self.assertEqual(performance["progression"]["tier"]["key"], "initiate")

        profile = self.client.get("/api/v1/auth/participants/progress_player/")
        self.assertEqual(profile.status_code, 200, profile.content)
        body = profile.json()
        self.assertIsNone(body["standing"])
        self.assertIsNone(body["competition"]["position"])
        self.assertTrue(body["competition"]["frozen"])
        self.assertEqual(body["progression"]["xp"], 100)
        self.assertEqual(len(body["first_blood_achievements"]), 1)
        self.assertEqual(body["first_blood_achievements"][0]["challenge"]["id"], easy.pk)
        history_types = {item["type"] for item in body["achievement_history"]}
        self.assertIn("FIRST_BLOOD", history_types)
        self.assertIn("LEVEL", history_types)
        self.assertEqual(body["competition"]["flags_submitted"], 1)
        self.assertEqual(body["competition"]["first_bloods"], 1)

    def test_guest_permissions_remain_unchanged_and_guest_earns_no_xp(self):
        easy = self.make_challenge(title="Guest Block", flag="flag{guest}")
        guest_client = self.participant_client(self.guest)
        response = self.submit(guest_client, easy, "flag{guest}")
        self.assertIn(response.status_code, (403, 409), response.content)
        self.assertEqual(ProgressAward.objects.filter(user=self.guest).count(), 0)
        data = self.dashboard(guest_client)
        self.assertEqual(data["role"], "GUEST")
        self.assertNotIn("performance", data)
        denied = self.api_post(
            self.client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 100, "reason": "No access"},
        )
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 0)

    def test_statistics_survive_logout_and_login(self):
        easy = self.make_challenge(title="Persistent Progress", points=100, flag="flag{persist}")
        self.submit(self.client, easy, "flag{persist}")
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 100)
        logout = self.api_post(self.client, "/api/v1/auth/logout/", {})
        self.assertIn(logout.status_code, (200, 204), logout.content)
        fresh_client = self.participant_client(self.player)
        data = self.dashboard(fresh_client)
        self.assertEqual(data["performance"]["score"], 125)
        self.assertEqual(data["performance"]["solved"], 1)
        self.assertEqual(data["performance"]["progression"]["xp"], 100)
        self.assertEqual(ProgressAward.objects.filter(user=self.player, event=self.event).count(), 1)

    def test_administrative_corrections_are_authorized_audited_and_competition_neutral(self):
        scorer = self.make_admin("correction-admin@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        admin_client = self.admin_client(scorer)
        denied = self.api_post(
            self.client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 100, "reason": "Denied"},
        )
        self.assertEqual(denied.status_code, 403)
        no_reason = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 100, "reason": ""},
        )
        self.assertEqual(no_reason.status_code, 400)
        zero = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 0, "reason": "Zero"},
        )
        self.assertEqual(zero.status_code, 400)
        too_low = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": -10, "reason": "Negative total"},
        )
        self.assertEqual(too_low.status_code, 400)

        corrected = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": -5, "reason": "Invalid initial seed"},
        )
        self.assertEqual(corrected.status_code, 400)
        positive = self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 450, "reason": "Reviewed migration bonus"},
        )
        self.assertEqual(positive.status_code, 201, positive.content)
        self.assertEqual(positive.json()["xp_awarded"], 450)
        self.assertEqual(positive.json()["awarded_by_id"], scorer.pk)
        award = ProgressAward.objects.get(pk=positive.json()["id"])
        self.assertEqual(award.awarded_by_id, scorer.pk)
        self.assertTrue(award.reason.startswith("Administrative correction:"))
        self.assertEqual(scoring_services.ledger_total(self.event.pk, self.player.pk), 0)
        audit = AuditLog.objects.get(action_code="progression.adjustment")
        self.assertEqual(audit.actor_id, scorer.pk)
        self.assertEqual(audit.after_state["total_xp"], 450)
        self.assertEqual(audit.reason, "Reviewed migration bonus")
        with self.assertRaises(RuntimeError):
            award.delete()

    def test_achievement_history_is_built_from_real_solves_and_corrections(self):
        easy = self.make_challenge(title="History Solve", points=100, flag="flag{history}")
        self.submit(self.client, easy, "flag{history}")
        scorer = self.make_admin("history-admin@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        admin_client = self.admin_client(scorer)
        self.api_post(
            admin_client,
            "/api/v1/admin/progression/adjustments/",
            {"event": self.event.slug, "user_id": self.player.pk, "xp": 3200, "reason": "Reviewed history correction"},
        )
        profile = self.client.get("/api/v1/auth/participants/progress_player/").json()
        self.assertEqual(profile["progression"]["xp"], 3300)
        self.assertEqual(profile["progression"]["tier"]["key"], "expert")
        achievements = {item["achievement"] for item in profile["achievement_history"]}
        self.assertIn("FIRST_BLOOD", achievements)
        self.assertIn("SOLVE_1", achievements)
        self.assertIn("TIER_EXPERT", achievements)
        self.assertIn("LEVEL_2", achievements)
        self.assertTrue(all(item["title"] and item["created_at"] for item in profile["achievement_history"]))
        self.assertEqual(profile["competition"]["points"], 125)
        self.assertEqual(profile["competition"]["position"], 1)

    def test_missing_solve_awards_can_be_recovered_from_authoritative_solves(self):
        easy = self.make_challenge(title="Recover Me", difficulty="HARD", points=100, flag="flag{recover}")
        solve = Solve.objects.create(
            event=self.event,
            challenge=easy,
            user=self.player,
            awarded_points=100,
            scoring_mode="FIXED",
            scoring_context={"strategy_key": "fixed"},
        )
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 0)
        self.assertEqual(services.reconcile_progress_for_event(self.event.pk), 1)
        self.assertEqual(services.reconcile_progress_for_event(self.event.pk), 0)
        award = ProgressAward.objects.get(solve=solve)
        self.assertEqual(award.xp_awarded, 275)
        self.assertEqual(award.difficulty_at_solve, "HARD")


class ProgressionConcurrencyTests(Phase2TestMixin, TransactionTestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="progression-race", first_blood_bonus_points=25)
        self.event.starts_at = timezone.now() - timedelta(hours=1)
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.player = self.make_competitor("race-one@example.ac.tz", "race_one", "REG/RACE/001")
        self.player2 = self.make_competitor("race-two@example.ac.tz", "race_two", "REG/RACE/002")
        self.challenge = Challenge.objects.create(
            event=self.event,
            title="Concurrent Solve",
            slug="concurrent-solve",
            category=category_reference_for_event(self.event, "Web", create=True),
            difficulty="EASY",
            points_mode=Challenge.PointsMode.FIXED,
            fixed_points=100,
            state=Challenge.State.PUBLISHED,
            flag_hash=challenge_services.hash_flag("flag{race}"),
        )

    def make_competitor(self, email, username, reg_no):
        user = self.make_participant(
            email, category="COMPETITOR", university=self.kiut, registration_number=reg_no
        )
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

    def run_threads(self, user_ids):
        barrier = threading.Barrier(len(user_ids))
        outcomes: list[str] = []
        lock = threading.Lock()

        def attempt(user_id):
            try:
                user = User.objects.get(pk=user_id)
                barrier.wait(timeout=10)
                response = submission_services.submit_flag(
                    user, challenge_id=self.challenge.pk, flag="flag{race}"
                )
                result = "DUPLICATE" if response.get("duplicate") else "CORRECT"
            except Exception as exc:  # pragma: no cover - surfaced in assertion
                result = f"ERROR:{type(exc).__name__}:{exc}"
            finally:
                connections.close_all()
            with lock:
                outcomes.append(result)

        threads = [threading.Thread(target=attempt, args=(uid,)) for uid in user_ids]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
            self.assertFalse(thread.is_alive(), "Concurrent submission thread did not finish.")
        return outcomes

    def test_same_participant_concurrent_submissions_award_one_solve_and_one_xp_award(self):
        outcomes = self.run_threads([self.player.pk, self.player.pk])
        self.assertEqual(sorted(outcomes), ["CORRECT", "DUPLICATE"], outcomes)
        self.assertEqual(Solve.objects.filter(challenge=self.challenge, user=self.player).count(), 1)
        self.assertEqual(ProgressAward.objects.filter(challenge=self.challenge, user=self.player).count(), 1)
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 100)
        self.assertEqual(scoring_services.ledger_total(self.event.pk, self.player.pk), 125)
        self.assertEqual(
            Notification.objects.filter(kind=Notification.Kind.FIRST_BLOOD, user=self.player).count(), 1
        )

    def test_different_participants_racing_award_first_blood_once_and_xp_each(self):
        outcomes = self.run_threads([self.player.pk, self.player2.pk])
        self.assertEqual(outcomes, ["CORRECT", "CORRECT"], outcomes)
        self.assertEqual(Solve.objects.filter(challenge=self.challenge).count(), 2)
        self.assertEqual(Solve.objects.filter(challenge=self.challenge, is_first_blood=True).count(), 1)
        self.assertEqual(ProgressAward.objects.filter(challenge=self.challenge).count(), 2)
        self.assertEqual(services.ledger_total(self.event.pk, self.player.pk), 100)
        self.assertEqual(services.ledger_total(self.event.pk, self.player2.pk), 100)
        self.assertEqual(
            Notification.objects.filter(kind=Notification.Kind.FIRST_BLOOD, event=self.event).count(), 1
        )
        self.assertEqual(
            ScoreLedger.objects.filter(challenge=self.challenge, entry_type=ScoreLedger.EntryType.FIRST_BLOOD).count(),
            1,
        )
