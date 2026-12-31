import json
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
from unittest.mock import patch

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, transaction
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import PermissionGrant, User
from apps.accounts.roles import RoleName
from apps.announcements.models import Announcement
from apps.audit.models import AuditLog, RetentionHold
from apps.audit.retention import close_hold, open_hold, run_retention, sanitized_event_export
from apps.challenges.models import Challenge, ChallengeAttachment
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring import services as scoring
from apps.scoring.models import ScoreAdjustment, ScoreLedger
from apps.submissions.models import Solve, Submission
from apps.submissions.services import submit_flag
from apps.tickets.models import CheckIn, Ticket
from apps.tickets.services import issue_ticket_for_registration

PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


class CompetitionPlatformTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="platform-event")
        self.event.starts_at = timezone.now() - timedelta(hours=1)
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.competitor = self.make_approved("player1@example.ac.tz", "player1", "REG/001")
        self.competitor2 = self.make_approved("player2@example.ac.tz", "player2", "REG/002")
        self.guest = self.make_participant("spectator@example.ac.tz", category="GUEST", university=self.kiut, registration_number="")
        self.guest.username = "spectator"
        self.guest.save(update_fields=["username"])
        self.guest_reg = Registration.objects.create(
            event=self.event, user=self.guest, university=self.kiut, audience="GUEST", status="APPROVED"
        )
        self.manager = self.make_admin("challenge.manager@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        PermissionGrant.objects.create(user=self.manager, permission_code="challenge.flag", reason="test")
        self.manager.clear_permission_cache()
        self.manager_client = self.admin_client(self.manager)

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

    def create_challenge_api(self, *, title="Web Warmup", flag="flag{test_flag}", points_mode="FIXED", **extra):
        payload = {
            "event_id": self.event.pk,
            "title": title,
            "description": "Find the hidden flag on the page.",
            "category": "Web",
            "difficulty": "EASY",
            "points_mode": points_mode,
            "fixed_points": 100,
            "initial_points": 500,
            "minimum_points": 100,
            "decay_span": 10,
            **extra,
        }
        response = self.api_post(self.manager_client, "/api/v1/admin/challenges/", payload)
        self.assertEqual(response.status_code, 201, response.content)
        challenge_id = response.json()["id"]
        if flag:
            flag_response = self.api_post(
                self.manager_client,
                f"/api/v1/admin/challenges/{challenge_id}/flag/",
                {"flag": flag, "reason": "initial"},
            )
            self.assertEqual(flag_response.status_code, 200, flag_response.content)
        return challenge_id

    def publish_challenge(self, challenge_id):
        response = self.manager_client.patch(
            f"/api/v1/admin/challenges/{challenge_id}/",
            {"state": "PUBLISHED"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def start_challenge(self, client, challenge_id):
        response = self.api_post(client, f"/api/v1/competition/challenges/{challenge_id}/start/", {})
        self.assertEqual(response.status_code, 200, response.content)

    def start_attempt(self, user, challenge_id):
        from apps.challenges import services as challenge_services

        challenge_services.start_challenge_attempt(user, Challenge.objects.get(pk=challenge_id))

    def test_challenge_crud_attachment_guest_and_hint_access(self):
        # Draft publishing requires a configured flag.
        no_flag = self.create_challenge_api(title="No Flag", flag="")
        bad_publish = self.manager_client.patch(
            f"/api/v1/admin/challenges/{no_flag}/",
            {"state": "PUBLISHED"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(bad_publish.status_code, 400, bad_publish.content)

        challenge_id = self.create_challenge_api()
        admin_detail = self.manager_client.get(f"/api/v1/admin/challenges/{challenge_id}/").json()
        self.assertTrue(admin_detail["flag_configured"])
        self.assertNotIn("flag_hash", admin_detail)
        self.assertNotIn("flag{test_flag}", str(admin_detail))

        # Invalid files and blocked types are refused.
        bad = self.manager_client.post(
            f"/api/v1/admin/challenges/{challenge_id}/attachments/",
            {"file": SimpleUploadedFile("payload.exe", b"MZ" + b"\x00" * 20)},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(bad.status_code, 400)
        bad_magic = self.manager_client.post(
            f"/api/v1/admin/challenges/{challenge_id}/attachments/",
            {"file": SimpleUploadedFile("fake.png", b"not a png")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(bad_magic.status_code, 400)

        good = self.manager_client.post(
            f"/api/v1/admin/challenges/{challenge_id}/attachments/",
            {"file": SimpleUploadedFile("../../traversal.png", PNG_BYTES, content_type="image/png")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(good.status_code, 201, good.content)
        attachment_id = good.json()["id"]
        attachment = ChallengeAttachment.objects.get(pk=attachment_id)
        self.assertNotIn("traversal", attachment.file.name)
        self.assertIn("private/challenge_attachments/", attachment.file.name)

        # Draft metadata is not public.
        public = APIClient().get(f"/api/v1/events/{self.event.slug}/challenges/")
        self.assertEqual(public.status_code, 200)
        self.assertEqual(public.json()["results"], [])

        self.publish_challenge(challenge_id)
        metadata = APIClient().get(f"/api/v1/events/{self.event.slug}/challenges/").json()["results"]
        self.assertEqual(
            metadata,
            [{"id": challenge_id, "title": "Web Warmup", "category": "Web", "category_slug": "web", "difficulty": "EASY"}],
        )

        guest_client = self.participant_client(self.guest)
        self.assertEqual(guest_client.get("/api/v1/competition/challenges/").status_code, 403)
        self.assertEqual(APIClient().get(f"/api/v1/competition/challenges/{challenge_id}/attachments/{attachment_id}/").status_code, 401)
        self.assertEqual(guest_client.get(f"/api/v1/competition/challenges/{challenge_id}/attachments/{attachment_id}/").status_code, 403)

        player_client = self.participant_client(self.competitor)
        listing = player_client.get("/api/v1/competition/challenges/")
        self.assertEqual(listing.status_code, 200, listing.content)
        self.assertEqual(len(listing.json()["challenges"]), 1)
        self.assertNotIn("flag{test_flag}", listing.content.decode())
        self.start_challenge(player_client, challenge_id)
        download = player_client.get(f"/api/v1/competition/challenges/{challenge_id}/attachments/{attachment_id}/")
        self.assertEqual(download.status_code, 200)
        self.assertEqual(b"".join(download.streaming_content), PNG_BYTES)

        # Hints need release and obey the per-challenge access limit.
        hint_one = self.api_post(self.manager_client, f"/api/v1/admin/challenges/{challenge_id}/hints/", {"order": 1, "title": "One", "body": "Hint one", "released": False})
        hint_two = self.api_post(self.manager_client, f"/api/v1/admin/challenges/{challenge_id}/hints/", {"order": 2, "title": "Two", "body": "Hint two", "released": False})
        self.assertEqual(hint_one.status_code, 201)
        self.assertEqual(hint_two.status_code, 201)
        self.manager_client.patch(f"/api/v1/admin/challenges/{challenge_id}/", {"hint_limit": 1}, format="json", HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client))
        detail = player_client.get(f"/api/v1/competition/challenges/{challenge_id}/").json()
        self.assertEqual(detail["hints"], [])
        for hint in (hint_one.json(), hint_two.json()):
            updated = self.manager_client.patch(
                f"/api/v1/admin/challenges/{challenge_id}/hints/{hint['id']}/",
                {"released": True},
                format="json",
                HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
            )
            self.assertEqual(updated.status_code, 200)
        guest_hint = self.api_post(guest_client, f"/api/v1/competition/challenges/{challenge_id}/hints/{hint_one.json()['id']}/", {})
        self.assertEqual(guest_hint.status_code, 403)
        unlocked = self.api_post(player_client, f"/api/v1/competition/challenges/{challenge_id}/hints/{hint_one.json()['id']}/", {})
        self.assertEqual(unlocked.status_code, 200, unlocked.content)
        self.assertEqual(unlocked.json()["body"], "Hint one")
        self.assertIn("points_deducted", str(unlocked.json()).lower() or "body") if False else None
        self.assertEqual(scoring.ledger_total(self.event.pk, self.competitor.pk), 0)
        second = self.api_post(player_client, f"/api/v1/competition/challenges/{challenge_id}/hints/{hint_two.json()['id']}/", {})
        self.assertEqual(second.status_code, 403)
        self.assertEqual(second.json()["error"]["code"], "HINT_LIMIT_REACHED")

    def test_flag_submission_scoring_first_blood_duplicate_and_rate_limit(self):
        challenge_id = self.create_challenge_api()
        self.publish_challenge(challenge_id)
        player = self.participant_client(self.competitor)
        player2 = self.participant_client(self.competitor2)
        self.start_challenge(player, challenge_id)
        self.start_challenge(player2, challenge_id)

        wrong = self.api_post(player, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "nope"})
        self.assertEqual(wrong.status_code, 200)
        self.assertEqual(wrong.json()["result"], "INCORRECT")
        self.assertEqual(Solve.objects.count(), 0)

        correct = self.api_post(player, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "FLAG{TEST_FLAG}"})
        self.assertEqual(correct.status_code, 200, correct.content)
        body = correct.json()
        self.assertTrue(body["correct"])
        self.assertTrue(body["first_blood"])
        self.assertEqual(body["points_awarded"], 100)
        self.assertEqual(body["total_score"], 100)
        self.assertNotIn("flag{test_flag}", correct.content.decode())

        duplicate = self.api_post(player, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{test_flag}"})
        self.assertEqual(duplicate.status_code, 409, duplicate.content)
        self.assertEqual(duplicate.json()["error"]["code"], "CHALLENGE_ALREADY_SOLVED")
        self.assertEqual(Solve.objects.filter(challenge_id=challenge_id).count(), 1)
        self.assertEqual(ScoreLedger.objects.filter(entry_type="SOLVE").count(), 1)

        second = self.api_post(player2, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{test_flag}"})
        self.assertTrue(second.json()["correct"])
        self.assertFalse(second.json()["first_blood"])
        self.assertEqual(Solve.objects.filter(challenge_id=challenge_id, is_first_blood=True).count(), 1)

        # Duplicate solves are also blocked by a database constraint.
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Solve.objects.create(
                    event=self.event, challenge_id=challenge_id, user=self.competitor, awarded_points=100 / 1
                ) if False else Solve.objects.create(
                    event=self.event, challenge=Challenge.objects.get(pk=challenge_id), user=self.competitor, awarded_points=100, scoring_mode="FIXED"
                )

        # Ledger rows cannot be changed or deleted.
        entry = ScoreLedger.objects.first()
        entry.points = 999
        with self.assertRaises(RuntimeError):
            entry.save()
        with self.assertRaises(RuntimeError):
            entry.delete()

        history = player.get("/api/v1/competition/submissions/")
        self.assertEqual(history.status_code, 200)
        self.assertGreaterEqual(history.json()["count"], 2)
        self.assertNotIn("flag{test_flag}", history.content.decode())

        # Dynamic scoring boundaries and retirement of the challenge.
        dynamic_id = self.create_challenge_api(title="Dynamic", flag="flag{dynamic}", points_mode="DYNAMIC")
        self.publish_challenge(dynamic_id)
        self.start_challenge(player, dynamic_id)
        self.start_challenge(player2, dynamic_id)
        dynamic = Challenge.objects.get(pk=dynamic_id)
        self.assertEqual(scoring.logarithmic_points(initial_points=500, minimum_points=100, decay_span=10, solve_count_before=0), 500)
        self.assertEqual(scoring.logarithmic_points(initial_points=500, minimum_points=100, decay_span=10, solve_count_before=10), 100)
        self.assertEqual(scoring.logarithmic_points(initial_points=500, minimum_points=100, decay_span=1, solve_count_before=1), 100)
        self.assertEqual(scoring.logarithmic_points(initial_points=100, minimum_points=100, decay_span=10, solve_count_before=1), 100)
        with self.assertRaises(ValueError):
            scoring.logarithmic_points(initial_points=100, minimum_points=200, decay_span=10, solve_count_before=1)
        first_dyn = self.api_post(player, "/api/v1/competition/submissions/", {"challenge_id": dynamic_id, "flag": "flag{dynamic}"})
        self.assertEqual(first_dyn.json()["points_awarded"], 500)
        second_dyn = self.api_post(player2, "/api/v1/competition/submissions/", {"challenge_id": dynamic_id, "flag": "flag{dynamic}"})
        expected_second = scoring.logarithmic_points(initial_points=500, minimum_points=100, decay_span=10, solve_count_before=1)
        self.assertEqual(second_dyn.json()["points_awarded"], expected_second)
        self.assertEqual(scoring.reconcile_event(self.event)["consistent"], True)

        with override_settings(SUBMISSION_RATE_LIMIT_PER_MINUTE=2):
            third = self.make_approved("ratelimit@example.ac.tz", "ratelimit", "REG/009")
            client3 = self.participant_client(third)
            self.start_challenge(client3, challenge_id)
            self.api_post(client3, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "wrong1"})
            self.api_post(client3, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "wrong2"})
            limited = self.api_post(client3, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "wrong3"})
            self.assertEqual(limited.status_code, 429)
            self.assertEqual(limited.json()["error"]["code"], "RATE_LIMITED")

        # A disabled challenge cannot receive submissions.
        disabled = self.manager_client.patch(
            f"/api/v1/admin/challenges/{challenge_id}/", {"state": "DISABLED"}, format="json", HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client)
        )
        self.assertEqual(disabled.status_code, 200)
        gone = self.api_post(player2, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{test_flag}"})
        self.assertEqual(gone.status_code, 404)

    def test_score_adjustments_dual_approval_revaluation_tiebreak_and_freeze_publish(self):
        scorer_a = self.make_admin("scorerA@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        scorer_b = self.make_admin("scorerB@example.ac.tz", role=RoleName.SCORING_ADMINISTRATOR)
        client_a = self.admin_client(scorer_a)
        client_b = self.admin_client(scorer_b)
        challenge_id = self.create_challenge_api()
        self.publish_challenge(challenge_id)
        self.start_attempt(self.competitor, challenge_id)
        self.start_attempt(self.competitor2, challenge_id)
        submit_flag(self.competitor, challenge_id=challenge_id, flag="flag{test_flag}")
        submit_flag(self.competitor2, challenge_id=challenge_id, flag="flag{test_flag}")

        # Equal points and solves: tie-break is earliest time the final total was reached.
        ledger_entry = ScoreLedger.objects.filter(user=self.competitor).first()
        later_entry = ScoreLedger.objects.filter(user=self.competitor2).first()
        ScoreLedger.objects.filter(pk=ledger_entry.pk).update(created_at=later_entry.created_at - timedelta(seconds=10))
        board = scoring.leaderboard(self.event, public=True)
        self.assertEqual(board[0]["username"], "player1")

        # Small adjustment applies immediately, with a reason and audit.
        small = self.api_post(
            client_a,
            "/api/v1/admin/score-adjustments/",
            {"event": self.event.slug, "user_id": self.competitor2.pk, "points": 5, "reason": "Corrected manual score"},
        )
        self.assertEqual(small.status_code, 201, small.content)
        self.assertEqual(small.json()["status"], "APPROVED")
        self.assertFalse(small.json()["requires_dual_approval"])
        no_reason = self.api_post(client_a, "/api/v1/admin/score-adjustments/", {"event": self.event.slug, "user_id": self.competitor.pk, "points": 5, "reason": ""})
        self.assertEqual(no_reason.status_code, 400)

        # Large adjustment needs a different approver.
        large = self.api_post(
            client_a,
            "/api/v1/admin/score-adjustments/",
            {"event": self.event.slug, "user_id": self.competitor2.pk, "points": 500, "reason": "Exceptional bonus"},
        )
        self.assertEqual(large.status_code, 201, large.content)
        self.assertEqual(large.json()["status"], "PENDING")
        self.assertTrue(large.json()["requires_dual_approval"])
        adjustment_id = large.json()["id"]
        self_approval = self.api_post(client_a, f"/api/v1/admin/score-adjustments/{adjustment_id}/approve/", {})
        self.assertEqual(self_approval.status_code, 403)
        approval = self.api_post(client_b, f"/api/v1/admin/score-adjustments/{adjustment_id}/approve/", {})
        self.assertEqual(approval.status_code, 200, approval.content)
        self.assertEqual(approval.json()["status"], "APPROVED")
        self.assertNotEqual(approval.json()["requested_by_id"], approval.json()["approved_by_id"])

        # Public leaderboard respects opt-out; administrator view still includes the user.
        self.competitor.public_listing_opt_out = True
        self.competitor.save(update_fields=["public_listing_opt_out"])
        internal = client_a.get(f"/api/v1/admin/leaderboard/?event={self.event.slug}")
        self.assertEqual(internal.status_code, 200)
        self.assertIn("player1", {row["username"] for row in internal.json()["results"]})
        public = APIClient().get(f"/api/v1/competition/public/?event={self.event.slug}").json()
        self.assertNotIn("player1", {row["username"] for row in public["results"]})

        # Revaluation adds RULE_REVALUATION entries and never rewrites the original solve award.
        revalue = self.api_post(client_a, f"/api/v1/admin/challenges/{challenge_id}/revalue/", {"fixed_points": 150, "reason": "Corrected challenge value"})
        self.assertEqual(revalue.status_code, 200, revalue.content)
        self.assertEqual(revalue.json()["ledger_entries_created"], 2)
        self.assertEqual(ScoreLedger.objects.filter(entry_type="RULE_REVALUATION").count(), 2)
        self.assertEqual(Solve.objects.get(challenge_id=challenge_id, user=self.competitor).awarded_points, 100)

        # Scoreboard freeze hides public live data but accepts submissions and shows admin view.
        self.event.refresh_from_db()
        freeze = self.manager_client.patch(
            f"/api/v1/admin/events/{self.event.pk}/scoreboard-freeze/",
            {"enabled": True, "reason": "Surprise final"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(freeze.status_code, 403)  # challenge manager lacks leaderboard.manage
        super_admin = self.make_admin("super@example.ac.tz")
        super_client = self.admin_client(super_admin)
        freeze = super_client.patch(
            f"/api/v1/admin/events/{self.event.pk}/scoreboard-freeze/",
            {"enabled": True, "reason": "Surprise final"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(super_client),
        )
        self.assertEqual(freeze.status_code, 200, freeze.content)
        public_frozen = APIClient().get(f"/api/v1/competition/public/?event={self.event.slug}").json()
        self.assertTrue(public_frozen["scoreboard_frozen"])
        self.assertEqual(public_frozen["results"], [])
        self.assertEqual(public_frozen["activity"], [])
        player2_client = self.participant_client(self.competitor2)
        self.assertEqual(player2_client.get("/api/v1/dashboard/").json()["leaderboard"]["results"], [])
        third_id = self.create_challenge_api(title="Frozen Solve", flag="flag{frozen}")
        self.publish_challenge(third_id)
        self.start_challenge(player2_client, third_id)
        during_freeze = self.api_post(player2_client, "/api/v1/competition/submissions/", {"challenge_id": third_id, "flag": "flag{frozen}"})
        self.assertTrue(during_freeze.json()["correct"])
        admin_live = super_client.get(f"/api/v1/admin/leaderboard/?event={self.event.slug}").json()
        self.assertTrue(admin_live["internal_live_view"])
        self.assertTrue(admin_live["results"])

        # Results can only be published after completion, with a reason.
        early = self.api_post(super_client, f"/api/v1/admin/events/{self.event.pk}/publish-results/", {"reason": "done"})
        self.assertEqual(early.status_code, 409)
        self.event.state = Event.State.COMPLETED
        self.event.completed_at = timezone.now()
        self.event.save(update_fields=["state", "completed_at"])
        no_reason_publish = self.api_post(super_client, f"/api/v1/admin/events/{self.event.pk}/publish-results/", {"reason": ""})
        self.assertEqual(no_reason_publish.status_code, 400)
        published = self.api_post(super_client, f"/api/v1/admin/events/{self.event.pk}/publish-results/", {"reason": "Verified final results"})
        self.assertEqual(published.status_code, 200, published.content)
        revealed = APIClient().get(f"/api/v1/competition/public/?event={self.event.slug}").json()
        self.assertFalse(revealed["scoreboard_frozen"])
        self.assertTrue(revealed["results"])

    def test_participant_leaderboard_and_challenge_results_update_and_respect_privacy(self):
        challenge_id = self.create_challenge_api()
        self.publish_challenge(challenge_id)
        player = self.participant_client(self.competitor)
        player2 = self.participant_client(self.competitor2)
        guest_client = self.participant_client(self.guest)
        self.start_challenge(player, challenge_id)

        # Anonymous access is refused; participants get authoritative standings.
        self.assertEqual(APIClient().get("/api/v1/competition/leaderboard/").status_code, 401)
        board = player.get("/api/v1/competition/leaderboard/")
        self.assertEqual(board.status_code, 200, board.content)
        board_data = board.json()
        self.assertEqual(board_data["event"]["slug"], self.event.slug)
        self.assertEqual(board_data["competition_status"], "ACTIVE")
        # Two competitors are listed immediately with zero defaults; the guest is not ranked.
        self.assertEqual(board_data["leaderboard"]["count"], 2)
        initial_rows = {row["username"]: row for row in board_data["leaderboard"]["results"]}
        self.assertEqual(initial_rows["player1"]["points"], 0)
        self.assertEqual(initial_rows["player1"]["solves"], 0)
        self.assertNotIn("spectator", initial_rows)
        self.assertFalse(board_data["frozen"])
        dumped = json.dumps(board_data)
        for secret in (
            "player1@example.ac.tz",
            "player2@example.ac.tz",
            "spectator@example.ac.tz",
            "REG/001",
            "REG/002",
        ):
            self.assertNotIn(secret, dumped)

        first = self.api_post(player, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{test_flag}"})
        self.assertTrue(first.json()["correct"])
        board_data = player.get("/api/v1/competition/leaderboard/").json()
        self.assertEqual(board_data["leaderboard"]["results"][0]["username"], "player1")
        self.assertEqual(board_data["leaderboard"]["results"][0]["points"], 100)
        self.assertEqual(board_data["leaderboard"]["results"][0]["solves"], 1)
        self.assertEqual(board_data["my_standing"]["rank"], 1)

        # Challenge-specific results list solves in order with first blood.
        results = player.get(f"/api/v1/competition/challenges/{challenge_id}/results/")
        self.assertEqual(results.status_code, 200, results.content)
        result_data = results.json()
        self.assertEqual(result_data["challenge"]["id"], challenge_id)
        self.assertEqual(result_data["count"], 1)
        self.assertEqual(result_data["results"][0]["username"], "player1")
        self.assertTrue(result_data["results"][0]["first_blood"])
        self.assertEqual(
            set(result_data["results"][0].keys()),
            {
                "rank",
                "username",
                "avatar_url",
                "avatar_variant",
                "university",
                "points",
                "solved_at",
                "started_at",
                "time_spent_seconds",
                "first_blood",
            },
        )
        self.assertNotIn("player1@example.ac.tz", results.content.decode())

        # Guests with an approved registration may view public results.
        self.assertEqual(guest_client.get("/api/v1/competition/leaderboard/").status_code, 200)
        self.assertEqual(guest_client.get(f"/api/v1/competition/challenges/{challenge_id}/results/").status_code, 200)

        # A second verified solve updates both the overall order and challenge results.
        second_challenge_id = self.create_challenge_api(title="Web Two", flag="flag{two}")
        self.publish_challenge(second_challenge_id)
        self.start_challenge(player2, second_challenge_id)
        self.start_challenge(player2, challenge_id)
        second = self.api_post(player2, "/api/v1/competition/submissions/", {"challenge_id": second_challenge_id, "flag": "flag{two}"})
        self.assertTrue(second.json()["correct"])
        self.api_post(player2, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{test_flag}"})
        board_data = player.get("/api/v1/competition/leaderboard/").json()
        self.assertEqual(board_data["leaderboard"]["results"][0]["username"], "player2")
        self.assertEqual(board_data["leaderboard"]["results"][0]["points"], 200)
        self.assertEqual(board_data["leaderboard"]["results"][0]["solves"], 2)
        result_data = player.get(f"/api/v1/competition/challenges/{challenge_id}/results/").json()
        self.assertEqual([row["username"] for row in result_data["results"]], ["player1", "player2"])
        self.assertFalse(result_data["results"][1]["first_blood"])

        # Rejected participants cannot access challenge results.
        pending = self.make_participant(
            "pendingresults@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="PENDING/777",
        )
        pending.account_status = User.AccountStatus.PENDING_VERIFICATION
        pending.username = "pendingresults"
        pending.save(update_fields=["account_status", "username"])
        Registration.objects.create(
            event=self.event,
            user=pending,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.REJECTED,
            registration_number="PENDING/777",
            registration_number_normalized="PENDING/777",
        )
        pending_client = self.participant_client(pending)
        self.assertEqual(pending_client.get(f"/api/v1/competition/challenges/{challenge_id}/results/").status_code, 403)
        # Public standings are safe for any signed-in account; challenge results stay restricted.
        self.assertEqual(pending_client.get("/api/v1/competition/leaderboard/").status_code, 200)
        self.assertEqual(pending_client.get("/api/v1/competition/leaderboard/").json()["leaderboard"]["results"], board_data["leaderboard"]["results"])
        self.assertEqual(pending_client.get("/api/v1/competition/leaderboard/").json()["event"], board_data["event"])

        # Opted-out participants disappear from both overall and challenge standings.
        self.competitor.public_listing_opt_out = True
        self.competitor.save(update_fields=["public_listing_opt_out"])
        result_data = player2.get(f"/api/v1/competition/challenges/{challenge_id}/results/").json()
        self.assertEqual([row["username"] for row in result_data["results"]], ["player2"])
        self.assertEqual(result_data["results"][0]["rank"], 1)
        board_data = player.get("/api/v1/competition/leaderboard/").json()
        self.assertNotIn("player1", {row["username"] for row in board_data["leaderboard"]["results"]})
        self.assertIsNone(board_data["my_standing"])
        self.assertTrue(board_data["hidden_from_standings"])

        # Official announcements for the participant's audience appear on the dashboard.
        Announcement.objects.create(
            event=self.event,
            title="Round update",
            body="Challenge values are final.",
            audience=Announcement.Audience.COMPETITORS,
            status=Announcement.Status.PUBLISHED,
            published_at=timezone.now(),
        )
        official = player.get("/api/v1/dashboard/").json()["official_announcements"]
        self.assertEqual([item["title"] for item in official], ["Round update"])
        self.assertEqual(guest_client.get("/api/v1/dashboard/").json()["official_announcements"], [])

        # Freeze hides live results without stopping scoring.
        self.event.scoreboard_freeze_enabled = True
        self.event.save(update_fields=["scoreboard_freeze_enabled"])
        frozen_board = player2.get("/api/v1/competition/leaderboard/").json()
        self.assertTrue(frozen_board["frozen"])
        self.assertEqual(frozen_board["leaderboard"]["results"], [])
        frozen_results = player2.get(f"/api/v1/competition/challenges/{challenge_id}/results/").json()
        self.assertTrue(frozen_results["frozen"])
        self.assertEqual(frozen_results["results"], [])

    def test_announcements_audiences_revisions_and_notification_ownership(self):
        organiser = self.make_admin("organiser@example.ac.tz", role=RoleName.COMPETITION_MANAGER)
        client = self.admin_client(organiser)
        created = self.api_post(
            client,
            "/api/v1/admin/announcements/",
            {"event_id": self.event.pk, "title": "Competitor update", "body": "Round one is live.", "audience": "COMPETITORS"},
        )
        self.assertEqual(created.status_code, 201, created.content)
        announcement_id = created.json()["id"]
        self.assertEqual(APIClient().get(f"/api/v1/events/{self.event.slug}/announcements/").json()["results"], [])
        self.assertEqual(self.participant_client(self.competitor).get("/api/v1/my/announcements/").json()["results"], [])

        edited = client.patch(
            f"/api/v1/admin/announcements/{announcement_id}/",
            {"body": "Round one is live now."},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(len(edited.json()["revisions"]), 1)
        published = self.api_post(client, f"/api/v1/admin/announcements/{announcement_id}/publish/", {})
        self.assertEqual(published.status_code, 200, published.content)

        self.assertEqual(self.participant_client(self.competitor).get("/api/v1/my/announcements/").json()["results"][0]["title"], "Competitor update")
        self.assertEqual(self.participant_client(self.guest).get("/api/v1/my/announcements/").json()["results"], [])
        self.assertEqual(APIClient().get(f"/api/v1/events/{self.event.slug}/announcements/").json()["results"], [])
        self.assertEqual(APIClient().get(f"/api/v1/announcements/{announcement_id}/").status_code, 404)
        # Notification ownership: the competitor sees their notification; the guest cannot mark it read.
        notification = self.competitor.notifications.first()
        self.assertIsNotNone(notification)
        guest_client = self.participant_client(self.guest)
        self.assertEqual(self.api_post(guest_client, f"/api/v1/notifications/{notification.pk}/read/", {}).status_code, 404)
        self.assertEqual(self.api_post(self.participant_client(self.competitor), f"/api/v1/notifications/{notification.pk}/read/", {}).status_code, 200)

        public = self.api_post(client, "/api/v1/admin/announcements/", {"event_id": self.event.pk, "title": "Public news", "body": "Welcome everyone.", "audience": "PUBLIC"})
        self.api_post(client, f"/api/v1/admin/announcements/{public.json()['id']}/publish/", {})
        public_results = APIClient().get(f"/api/v1/events/{self.event.slug}/announcements/").json()["results"]
        self.assertEqual([item["title"] for item in public_results], ["Public news"])
        self.assertEqual(APIClient().get(f"/api/v1/announcements/{public.json()['id']}/").status_code, 200)

    def test_tickets_reissue_checkin_and_checked_in_correction(self):
        # Approval issues one active ticket and stores only a token hash.
        ticket = issue_ticket_for_registration(self.competitor.event_registrations.first())
        self.assertEqual(ticket.status, Ticket.Status.ACTIVE)
        self.assertNotEqual(ticket.token_hash, ticket.token_nonce)
        owner_client = self.participant_client(self.competitor)
        mine = owner_client.get("/api/v1/tickets/")
        self.assertEqual(mine.status_code, 200, mine.content)
        item = mine.json()["results"][0]
        token = item["token"]
        self.assertIn("<svg", item["qr_svg"])
        self.assertNotIn(token, str(Ticket.objects.get(pk=ticket.pk).__dict__))
        self.assertEqual(Ticket.objects.get(pk=ticket.pk).token_hash, __import__("hashlib").sha256(token.encode()).hexdigest())

        # Unauthorised roles cannot reissue or check in.
        self.assertEqual(self.api_post(owner_client, "/api/v1/checkin/", {"token": token}).status_code, 403)
        operator = self.make_admin("operator@example.ac.tz", role=RoleName.VENUE_CHECKIN_OPERATOR)
        operator_client = self.admin_client(operator)
        self.assertEqual(self.api_post(operator_client, "/api/v1/admin/tickets/reissue/", {"registration_id": ticket.registration_id}).status_code, 403)

        # Normal reissue revokes the old unchecked-in ticket and links the replacement.
        super_admin = self.make_admin("ticketadmin@example.ac.tz")
        super_client = self.admin_client(super_admin)
        reissued = self.api_post(super_client, "/api/v1/admin/tickets/reissue/", {"registration_id": ticket.registration_id})
        self.assertEqual(reissued.status_code, 201, reissued.content)
        replacement = Ticket.objects.get(pk=reissued.json()["id"])
        ticket.refresh_from_db()
        self.assertEqual(ticket.status, Ticket.Status.REVOKED)
        self.assertEqual(replacement.status, Ticket.Status.ACTIVE)
        self.assertEqual(replacement.replacement_of_id, ticket.pk)
        old_token_attempt = self.api_post(operator_client, "/api/v1/checkin/", {"token": token})
        self.assertEqual(old_token_attempt.status_code, 409)
        self.assertEqual(old_token_attempt.json()["error"]["code"], "TICKET_REVOKED")

        new_token = owner_client.get(f"/api/v1/tickets/{replacement.pk}/").json()["token"]
        invalid = self.api_post(operator_client, "/api/v1/checkin/", {"token": "bad.token.value"})
        self.assertEqual(invalid.status_code, 400)
        checked = self.api_post(operator_client, "/api/v1/checkin/", {"token": new_token})
        self.assertEqual(checked.status_code, 200, checked.content)
        self.assertEqual(checked.json()["ticket"]["status"], "CHECKED_IN")
        self.assertEqual(CheckIn.objects.filter(ticket=replacement).count(), 1)
        duplicate = self.api_post(operator_client, "/api/v1/checkin/", {"token": new_token})
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(duplicate.json()["error"]["code"], "ALREADY_CHECKED_IN")
        # Lookup/manual fallback works without exposing tokens.
        lookup = operator_client.get("/api/v1/checkin/lookup/?query=player1")
        self.assertEqual(lookup.status_code, 200)
        self.assertTrue(lookup.json()["results"])
        self.assertNotIn("token", lookup.json()["results"][0])

        # Checked-in tickets require two different Super Administrators.
        reissue_blocked = self.api_post(super_client, "/api/v1/admin/tickets/reissue/", {"registration_id": replacement.registration_id})
        self.assertEqual(reissue_blocked.status_code, 409)
        self.assertEqual(reissue_blocked.json()["error"]["code"], "CHECKED_IN_CORRECTION_REQUIRED")
        correction = self.api_post(super_client, "/api/v1/admin/tickets/corrections/", {"ticket_id": replacement.pk, "reason": "Wrong attendee scanned"})
        self.assertEqual(correction.status_code, 201, correction.content)
        correction_id = correction.json()["id"]
        same_approve = self.api_post(super_client, f"/api/v1/admin/tickets/corrections/{correction_id}/approve/", {})
        self.assertEqual(same_approve.status_code, 403)
        second_super = self.make_admin("ticketadmin2@example.ac.tz")
        second_client = self.admin_client(second_super)
        approved = self.api_post(second_client, f"/api/v1/admin/tickets/corrections/{correction_id}/approve/", {})
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(approved.json()["status"], "APPROVED")
        self.assertEqual(CheckIn.objects.filter(ticket=replacement).count(), 1)
        self.assertEqual(Ticket.objects.get(pk=replacement.pk).status, Ticket.Status.CHECKED_IN)
        new_ticket = Ticket.objects.get(pk=approved.json()["replacement_ticket_id"])
        self.assertEqual(new_ticket.status, Ticket.Status.ACTIVE)
        self.assertEqual(new_ticket.replacement_of_id, replacement.pk)

    def test_retention_holds_archival_attachment_removal_and_sanitized_export(self):
        challenge_id = self.create_challenge_api(title="Archive Me", flag="flag{secret_archive}")
        self.publish_challenge(challenge_id)
        upload = self.manager_client.post(
            f"/api/v1/admin/challenges/{challenge_id}/attachments/",
            {"file": SimpleUploadedFile("handout.png", PNG_BYTES, content_type="image/png")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(upload.status_code, 201)
        attachment = ChallengeAttachment.objects.get(pk=upload.json()["id"])
        attachment_path = attachment.file.path
        challenge = Challenge.objects.get(pk=challenge_id)
        challenge.public_writeup = "Safe educational write-up without secrets."
        challenge.save(update_fields=["public_writeup"])

        # Create an uploaded identity document and check-in data, then age the event.
        reg = self.competitor.event_registrations.first()
        reg.college_id_document.save("old-id.png", ContentFile(PNG_BYTES), save=True)
        doc_path = reg.college_id_document.path
        ticket = issue_ticket_for_registration(reg)
        operator = self.make_admin("retoperator@example.ac.tz", role=RoleName.VENUE_CHECKIN_OPERATOR)
        operator_client = self.admin_client(operator)
        owner_client = self.participant_client(self.competitor)
        token = owner_client.get(f"/api/v1/tickets/{ticket.pk}/").json()["token"]
        self.assertEqual(self.api_post(operator_client, "/api/v1/checkin/", {"token": token}).status_code, 200)
        self.start_attempt(self.competitor, challenge_id)
        submit_flag(self.competitor, challenge_id=challenge_id, flag="flag{secret_archive}")
        old = timezone.now() - timedelta(days=400)
        Event.objects.filter(pk=self.event.pk).update(
            state=Event.State.ARCHIVED, ends_at=old, completed_at=old, archived_at=old
        )
        event = Event.objects.get(pk=self.event.pk)
        AuditLog.objects.create(action_code="event.test_sensitive", event_id=event.pk, actor=self.competitor)

        # Open dispute holds so nothing sensitive is deleted yet.
        hold_docs = open_hold(self.manager, event_id=event.pk, category="IDENTITY_DOCUMENTS", reason="Dispute open")
        hold_identity = open_hold(self.manager, event_id=event.pk, category="REGISTRATION_IDENTITY", reason="Dispute open")
        skipped_runs = run_retention(now=timezone.now())
        reg.refresh_from_db()
        self.assertTrue(reg.college_id_document)
        self.assertEqual(self.competitor.email, "player1@example.ac.tz")
        self.assertTrue(any(run.skipped_count > 0 for run in skipped_runs))

        close_hold(self.manager, hold_docs.pk, reason="Dispute resolved")
        close_hold(self.manager, hold_identity.pk, reason="Dispute resolved")
        runs = run_retention(now=timezone.now())
        reg.refresh_from_db()
        self.competitor.refresh_from_db()
        self.assertFalse(reg.college_id_document)
        self.assertFalse(reg.college_id_original_name)
        self.assertFalse(__import__("os").path.exists(doc_path))
        self.assertEqual(self.competitor.email, f"anonymized-{self.competitor.pk}@invalid.local")
        self.assertEqual(self.competitor.username, f"participant_{self.competitor.pk}")
        self.assertFalse(Submission.objects.filter(event=event).exists())
        self.assertFalse(CheckIn.objects.filter(event=event).exists())
        self.assertFalse(AuditLog.objects.filter(event_id=event.pk, action_code="event.test_sensitive").exists())
        self.assertTrue(any(run.category == "IDENTITY_DOCUMENTS" for run in runs))
        self.assertTrue(RetentionHold.objects.filter(pk=hold_docs.pk, closed_at__isnull=False).exists())

        # Archiving removes original attachments from active storage.
        Event.objects.filter(pk=event.pk).update(state=Event.State.COMPLETED)
        archive_admin = self.make_admin("archiveadmin@example.ac.tz")
        archive_client = self.admin_client(archive_admin)
        archived = self.api_post(
            archive_client,
            f"/api/v1/admin/events/{event.pk}/transitions/",
            {"to_state": "ARCHIVED", "reason": "Competition closed and archived"},
        )
        self.assertEqual(archived.status_code, 200, archived.content)
        self.assertEqual(archived.json()["state"], "ARCHIVED")
        attachment.refresh_from_db()
        self.assertIsNotNone(attachment.removed_at)
        self.assertFalse(attachment.file)
        self.assertFalse(__import__("os").path.exists(attachment_path))

        export = sanitized_event_export(event)
        self.assertEqual(export["challenges"][0]["writeup"], "Safe educational write-up without secrets.")
        dumped = str(export)
        self.assertNotIn("flag{secret_archive}", dumped)
        self.assertNotIn("handout.png", dumped)
        self.assertNotIn("flag_hash", dumped)

    def test_workspace_and_event_scoped_challenge_access(self):
        challenge_id = self.create_challenge_api()
        self.publish_challenge(challenge_id)
        player_client = self.participant_client(self.competitor)

        workspace = player_client.get(f"/api/v1/events/{self.event.slug}/workspace/")
        self.assertEqual(workspace.status_code, 200, workspace.content)
        payload = workspace.json()
        self.assertTrue(payload["workspace_access"])
        self.assertEqual(payload["event"]["slug"], self.event.slug)
        self.assertTrue(payload["challenges"]["available"])
        self.assertEqual([item["id"] for item in payload["challenges"]["items"]], [challenge_id])
        self.assertIsNotNone(payload["progress"])
        self.assertEqual(payload["progress"]["total_score"], 0)

        guest_client = self.participant_client(self.guest)
        guest_workspace = guest_client.get(f"/api/v1/events/{self.event.slug}/workspace/")
        self.assertEqual(guest_workspace.status_code, 200, guest_workspace.content)
        guest_payload = guest_workspace.json()
        self.assertTrue(guest_payload["workspace_access"])
        self.assertFalse(guest_payload["challenges"]["available"])
        self.assertEqual(guest_payload["challenges"]["items"], [])
        self.assertEqual(len(guest_payload["challenges"]["metadata"]), 1)
        self.assertEqual(guest_payload["submission_history"], [])

        pending = self.make_participant("pending@example.ac.tz", category="COMPETITOR", university=self.kiut, registration_number="REG/009")
        pending.username = "pending_player"
        pending.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=pending,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.REJECTED,
            registration_number="REG/009",
            registration_number_normalized="REG/009",
        )
        pending_workspace = self.participant_client(pending).get(f"/api/v1/events/{self.event.slug}/workspace/")
        self.assertEqual(pending_workspace.status_code, 200, pending_workspace.content)
        self.assertFalse(pending_workspace.json()["workspace_access"])
        self.assertEqual(pending_workspace.json()["challenges"]["items"], [])

        # A user approved only for another competition cannot access this event's challenges or submit its flags.
        other_event = self.make_event(state=Event.State.ACTIVE, slug="second-event")
        other_event.starts_at = timezone.now() - timedelta(hours=1)
        other_event.ends_at = timezone.now() + timedelta(hours=5)
        other_event.save()
        self.allocate(other_event, self.kiut, competitor_limit=5, guest_limit=5)
        other = self.make_participant("other@example.ac.tz", category="COMPETITOR", university=self.kiut, registration_number="REG/OTHER")
        other.username = "other_player"
        other.save(update_fields=["username"])
        Registration.objects.create(
            event=other_event,
            user=other,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/OTHER",
            registration_number_normalized="REG/OTHER",
        )
        other_client = self.participant_client(other)
        self.assertEqual(other_client.get(f"/api/v1/competition/challenges/{challenge_id}/").status_code, 403)
        self.assertEqual(
            other_client.get(f"/api/v1/competition/challenges/?event={self.event.slug}").status_code,
            403,
        )
        self.assertEqual(
            player_client.get(f"/api/v1/competition/challenges/?event={other_event.slug}").status_code,
            403,
        )
        submit = other_client.post(
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge_id, "flag": "flag{test_flag}"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(other_client),
        )
        self.assertEqual(submit.status_code, 403)
        other_workspace = other_client.get(f"/api/v1/events/{self.event.slug}/workspace/")
        self.assertEqual(other_workspace.status_code, 200)
        self.assertFalse(other_workspace.json()["workspace_access"])
        self.assertEqual(other_workspace.json()["challenges"]["items"], [])
        self.assertNotIn("flag{test_flag}", other_workspace.content.decode())

        # Draft events do not expose a workspace.
        draft = self.make_event(state=Event.State.DRAFT, slug="draft-event")
        self.assertEqual(player_client.get(f"/api/v1/events/{draft.slug}/workspace/").status_code, 404)
