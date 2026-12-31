from datetime import timedelta

from django.core.management import call_command
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import PermissionGrant
from apps.accounts.roles import RoleName
from apps.challenges.categories import CATEGORY_NAMES
from apps.challenges.models import Challenge, ChallengeTimer
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring.models import ScoreLedger
from apps.submissions.models import Solve

FLAG_ROT13 = "FLAG{ROT13_IS_NOT_ENCRYPTION}"


@override_settings(DJANGO_SECURE_COOKIES=False)
class ChallengeGameplayTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        # Registration is open and the competition starts in the future.
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="gameplay-event")
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.alpha = self.make_solver("alpha@example.ac.tz", "alpha", "REG/ALPHA")
        self.beta = self.make_solver("beta@example.ac.tz", "beta", "REG/BETA")
        self.alpha_client = self.participant_client(self.alpha)
        self.beta_client = self.participant_client(self.beta)
        self.root = self.make_admin("root@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True)
        PermissionGrant.objects.create(user=self.root, permission_code="challenge.flag", reason="test setup")
        self.root.clear_permission_cache()
        self.admin = self.admin_client(self.root)
        call_command("seed_challenges", "--event", self.event.slug, verbosity=0)
        self.challenge = Challenge.objects.get(event=self.event, slug="layers-of-welcome")

    def make_solver(self, email, username, reg_no):
        user = self.make_participant(
            email,
            category="COMPETITOR",
            university=self.kiut,
            registration_number=reg_no,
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

    def patch_admin(self, url, payload):
        return self.admin.patch(
            url,
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )

    def patch_participant(self, client, url, payload):
        return client.patch(
            url,
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )

    def test_all_challenges_and_categories_are_available_before_event_start(self):
        self.assertGreater(self.event.starts_at, timezone.now())
        listing = self.alpha_client.get(f"/api/v1/competition/challenges/?event={self.event.slug}")
        self.assertEqual(listing.status_code, 200, listing.content)
        body = listing.json()
        self.assertTrue(body["available"])
        self.assertEqual(body["total"], 50)
        self.assertEqual(len(body["challenges"]), 50)
        self.assertEqual(len({item["id"] for item in body["challenges"]}), 50)
        self.assertEqual(
            set(item["category"] for item in body["challenges"]),
            set(CATEGORY_NAMES) - {"Quantum"},
        )
        self.assertTrue(all(item["category_slug"] for item in body["challenges"]))

        categories = self.alpha_client.get(f"/api/v1/competition/challenge-categories/?event={self.event.slug}")
        self.assertEqual(categories.status_code, 200, categories.content)
        category_rows = categories.json()["results"]
        self.assertEqual([row["name"] for row in category_rows], CATEGORY_NAMES)
        self.assertEqual(len(category_rows), 8)
        self.assertTrue(all(row["description"] for row in category_rows))
        self.assertTrue(all(row["slug"] for row in category_rows))
        self.assertEqual(next(row for row in category_rows if row["slug"] == "quantum")["challenge_count"], 0)
        self.assertTrue(all(row["challenge_count"] > 0 for row in category_rows if row["slug"] != "quantum"))
        self.assertEqual(sum(row["challenge_count"] for row in category_rows), 50)
        self.assertEqual(
            sum(row["points_total"] for row in category_rows),
            sum(item["current_points"] for item in body["challenges"]),
        )

        asset_challenges = 0
        for item in body["challenges"]:
            detail = self.alpha_client.get(f"/api/v1/competition/challenges/{item['id']}/")
            self.assertEqual(detail.status_code, 200, detail.content)
            dumped = detail.content.decode()
            self.assertNotIn("flag_hash", dumped)
            self.assertNotIn("solution_guide", dumped)
            self.assertNotIn(FLAG_ROT13, dumped)
            self.assertNotIn("ROT13_IS_NOT_ENCRYPTION", dumped)
            self.assertNotIn("expected_answer", dumped)
            self.assertTrue(detail.json()["description"], item["slug"])
            self.assertTrue(detail.json()["hints"], item["slug"])
            if detail.json()["attachments"]:
                asset_challenges += 1
        # Only the pure text warm-up challenges have no downloadable asset.
        self.assertEqual(asset_challenges, 47)

        # No challenge has a future release gate.
        self.assertIsNone(Challenge.objects.filter(event=self.event, release_at__isnull=False).first())

    def test_timer_lifecycle_persists_across_sessions_and_records_solve_duration(self):
        url = f"/api/v1/competition/challenges/{self.challenge.pk}/timer/"

        initial = self.alpha_client.get(url)
        self.assertEqual(initial.status_code, 200, initial.content)
        self.assertEqual(initial.json()["status"], "NOT_STARTED")
        self.assertEqual(initial.json()["elapsed_ms"], 0)

        started = self.api_post(self.alpha_client, url, {"action": "start"})
        self.assertEqual(started.status_code, 200, started.content)
        self.assertEqual(started.json()["status"], "RUNNING")
        self.assertIsNotNone(started.json()["started_at"])
        self.assertGreaterEqual(started.json()["elapsed_ms"], 0)

        ChallengeTimer.objects.filter(user=self.alpha, challenge=self.challenge).update(
            running_since=timezone.now() - timedelta(seconds=65)
        )
        running = self.alpha_client.get(url).json()
        self.assertGreaterEqual(running["elapsed_ms"], 60000)

        paused = self.api_post(self.alpha_client, url, {"action": "pause"})
        self.assertEqual(paused.status_code, 200, paused.content)
        paused_body = paused.json()
        self.assertEqual(paused_body["status"], "PAUSED")
        self.assertFalse(paused_body["running"])
        self.assertGreaterEqual(paused_body["accumulated_ms"], 60000)

        # Refreshing or logging in again returns the same accumulated time.
        refresh_client = self.participant_client(self.alpha)
        refreshed = refresh_client.get(url).json()
        self.assertEqual(refreshed["status"], "PAUSED")
        self.assertEqual(refreshed["accumulated_ms"], paused_body["accumulated_ms"])
        self.assertEqual(refreshed["elapsed_ms"], paused_body["accumulated_ms"])

        resumed = self.api_post(refresh_client, url, {"action": "resume"})
        self.assertEqual(resumed.status_code, 200, resumed.content)
        self.assertEqual(resumed.json()["status"], "RUNNING")
        ChallengeTimer.objects.filter(user=self.alpha, challenge=self.challenge).update(
            running_since=timezone.now() - timedelta(seconds=30)
        )
        paused_again = self.api_post(refresh_client, url, {"action": "pause"}).json()
        self.assertGreaterEqual(paused_again["accumulated_ms"], paused_body["accumulated_ms"] + 30000)
        self.assertLess(paused_again["accumulated_ms"], paused_body["accumulated_ms"] + 45000)

        reset = self.api_post(refresh_client, url, {"action": "reset"})
        self.assertEqual(reset.status_code, 200, reset.content)
        self.assertEqual(reset.json()["status"], "NOT_STARTED")
        self.assertEqual(reset.json()["elapsed_ms"], 0)
        self.assertIsNone(reset.json()["started_at"])

        invalid = self.api_post(refresh_client, url, {"action": "teleport"})
        self.assertEqual(invalid.status_code, 400)

        # Each participant has a separate timer.
        other = self.beta_client.get(url)
        self.assertEqual(other.status_code, 200)
        self.assertEqual(other.json()["status"], "NOT_STARTED")

        # A solve records the server-side elapsed duration and closes the timer.
        self.api_post(refresh_client, url, {"action": "start"})
        ChallengeTimer.objects.filter(user=self.alpha, challenge=self.challenge).update(
            running_since=timezone.now() - timedelta(seconds=125)
        )
        solve = self.api_post(
            refresh_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": FLAG_ROT13},
        )
        self.assertEqual(solve.status_code, 200, solve.content)
        solve_body = solve.json()
        self.assertTrue(solve_body["correct"])
        self.assertGreaterEqual(solve_body["time_spent_seconds"], 120)
        self.assertLessEqual(solve_body["time_spent_seconds"], 140)

        stored = Solve.objects.get(challenge=self.challenge, user=self.alpha)
        self.assertIsNotNone(stored.started_at)
        self.assertGreaterEqual(stored.time_spent_seconds, 120)
        self.assertLessEqual(stored.time_spent_seconds, 140)

        completed = refresh_client.get(url).json()
        self.assertEqual(completed["status"], "COMPLETED")
        self.assertIsNotNone(completed["completed_at"])
        blocked_reset = self.api_post(refresh_client, url, {"action": "reset"})
        self.assertEqual(blocked_reset.status_code, 409)
        self.assertEqual(blocked_reset.json()["error"]["code"], "ALREADY_SOLVED")

    def test_first_blood_bonus_solve_history_leaderboard_and_duplicate_protection(self):
        configured = self.patch_admin(
            f"/api/v1/admin/challenges/{self.challenge.pk}/",
            {"first_blood_bonus_points": 80},
        )
        self.assertEqual(configured.status_code, 200, configured.content)
        self.assertEqual(configured.json()["first_blood_bonus_points"], 80)

        url = f"/api/v1/competition/challenges/{self.challenge.pk}/timer/"
        self.api_post(self.alpha_client, url, {"action": "start"})
        # Simulate a head start so the test exercises server-recorded timing without
        # waiting in real time.
        ChallengeTimer.objects.filter(user=self.alpha, challenge=self.challenge).update(
            running_since=timezone.now() - timedelta(seconds=125)
        )

        first = self.api_post(
            self.alpha_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": FLAG_ROT13},
        )
        self.assertEqual(first.status_code, 200, first.content)
        first_body = first.json()
        self.assertTrue(first_body["correct"])
        self.assertTrue(first_body["first_blood"])
        self.assertEqual(first_body["first_blood_bonus"], 80)
        self.assertEqual(first_body["points_awarded"], 180)
        self.assertEqual(first_body["total_score"], 180)
        self.assertEqual(
            ScoreLedger.objects.filter(event=self.event, user=self.alpha).count(),
            2,
        )

        duplicate = self.api_post(
            self.alpha_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": FLAG_ROT13},
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.content)
        self.assertEqual(duplicate.json()["error"]["code"], "CHALLENGE_ALREADY_SOLVED")
        self.assertEqual(Solve.objects.filter(challenge=self.challenge, user=self.alpha).count(), 1)
        self.assertEqual(ScoreLedger.objects.filter(event=self.event, user=self.alpha).count(), 2)

        # A second participant gets the base points, never First Blood.
        beta_started = self.api_post(self.beta_client, url, {"action": "start"})
        self.assertEqual(beta_started.status_code, 200, beta_started.content)
        second = self.api_post(
            self.beta_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": "flag{rot13_is_not_encryption}"},
        )
        self.assertEqual(second.status_code, 200, second.content)
        second_body = second.json()
        self.assertTrue(second_body["correct"])
        self.assertFalse(second_body["first_blood"])
        self.assertEqual(second_body["first_blood_bonus"], 0)
        self.assertEqual(second_body["points_awarded"], 100)
        self.assertEqual(second_body["total_score"], 100)

        self.challenge.refresh_from_db()
        self.assertEqual(self.challenge.first_blood_user_id, self.alpha.pk)
        self.assertIsNotNone(self.challenge.first_blood_at)
        self.assertEqual(self.challenge.solve_count, 2)

        history = self.beta_client.get(f"/api/v1/competition/challenges/{self.challenge.pk}/results/")
        self.assertEqual(history.status_code, 200, history.content)
        rows = history.json()["results"]
        self.assertEqual([row["username"] for row in rows], ["alpha", "beta"])
        self.assertEqual([row["first_blood"] for row in rows], [True, False])
        self.assertEqual(rows[0]["university"]["short_name"], "KIUT")
        self.assertGreaterEqual(rows[0]["time_spent_seconds"], 120)
        self.assertLessEqual(rows[0]["time_spent_seconds"], 140)
        self.assertIsNotNone(rows[1]["time_spent_seconds"])
        self.assertGreaterEqual(rows[1]["time_spent_seconds"], 0)
        # Solve history stores challenge points; First Blood bonus is audited separately.
        self.assertEqual([row["points"] for row in rows], [100, 100])

        leaderboard = self.alpha_client.get(f"/api/v1/competition/leaderboard/?event={self.event.slug}")
        self.assertEqual(leaderboard.status_code, 200, leaderboard.content)
        rows = {row["username"]: row for row in leaderboard.json()["leaderboard"]["results"]}
        self.assertEqual(rows["alpha"]["points"], 180)
        self.assertEqual(rows["alpha"]["solves"], 1)
        self.assertEqual(rows["alpha"]["first_bloods"], 1)
        self.assertEqual(rows["beta"]["points"], 100)
        self.assertEqual(rows["beta"]["solves"], 1)
        self.assertEqual(rows["beta"]["first_bloods"], 0)

    def test_admin_can_manage_challenges_and_participants_are_denied(self):
        categories = self.admin.get("/api/v1/admin/challenge-categories/")
        self.assertEqual(categories.status_code, 200)
        self.assertEqual(len(categories.json()["results"]), 8)
        self.assertEqual([row["slug"] for row in categories.json()["results"]], ["crypto", "web", "pwn", "forensic", "osint", "reversing", "quantum", "blockchain"])

        created = self.api_post(
            self.admin,
            "/api/v1/admin/challenges/",
            {
                "event_id": self.event.pk,
                "title": "Admin Added Challenge",
                "description": "A newly created admin challenge.",
                "category": "web",
                "difficulty": "EASY",
                "points_mode": "FIXED",
                "fixed_points": 175,
                "first_blood_bonus_points": 45,
                "initial_points": 500,
                "minimum_points": 100,
                "decay_span": 10,
            },
        )
        self.assertEqual(created.status_code, 201, created.content)
        created_id = created.json()["id"]
        self.assertEqual(created.json()["first_blood_bonus_points"], 45)
        self.assertEqual(created.json()["category"], "Web")
        self.assertEqual(created.json()["category_slug"], "web")
        flag_response = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{created_id}/flag/",
            {"flag": "FLAG{ADMIN_CREATED_TEST}", "reason": "test setup"},
        )
        self.assertEqual(flag_response.status_code, 200, flag_response.content)
        self.assertNotIn("FLAG{ADMIN_CREATED_TEST}", flag_response.content.decode())

        edited = self.patch_admin(
            f"/api/v1/admin/challenges/{self.challenge.pk}/",
            {
                "title": "Layered Welcome Edited",
                "fixed_points": 190,
                "first_blood_bonus_points": 70,
                "difficulty": "MEDIUM",
                "category": "crypto",
            },
        )
        self.assertEqual(edited.status_code, 200, edited.content)
        edited_body = edited.json()
        self.assertEqual(edited_body["title"], "Layered Welcome Edited")
        self.assertEqual(edited_body["fixed_points"], 190)
        self.assertEqual(edited_body["first_blood_bonus_points"], 70)
        self.assertEqual(edited_body["difficulty"], "MEDIUM")
        self.assertEqual(edited_body["category"], "Crypto")
        self.assertEqual(edited_body["category_slug"], "crypto")
        self.assertNotIn("flag_hash", edited_body)
        self.assertNotIn(FLAG_ROT13, edited.content.decode())

        # Participants see the updated metadata immediately.
        detail = self.alpha_client.get(f"/api/v1/competition/challenges/{self.challenge.pk}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["current_points"], 190)
        self.assertEqual(detail.json()["first_blood_bonus_points"], 70)
        self.assertEqual(detail.json()["title"], "Layered Welcome Edited")

        activity = self.admin.get(f"/api/v1/admin/challenges/{self.challenge.pk}/activity/")
        self.assertEqual(activity.status_code, 200, activity.content)
        self.assertEqual(activity.json()["solve_count"], 0)
        self.assertEqual(activity.json()["submission_counts"]["total"], 0)
        self.assertEqual(activity.json()["solvers"], [])

        # Disabling a challenge hides it from participants.
        disabled = self.patch_admin(
            f"/api/v1/admin/challenges/{self.challenge.pk}/",
            {"state": "DRAFT"},
        )
        self.assertEqual(disabled.status_code, 200, disabled.content)
        self.assertEqual(
            self.alpha_client.get(f"/api/v1/competition/challenges/{self.challenge.pk}/").status_code,
            404,
        )
        reenabled = self.patch_admin(
            f"/api/v1/admin/challenges/{self.challenge.pk}/",
            {"state": "PUBLISHED"},
        )
        self.assertEqual(reenabled.status_code, 200, reenabled.content)
        self.assertEqual(
            self.alpha_client.get(f"/api/v1/competition/challenges/{self.challenge.pk}/").status_code,
            200,
        )

        # Participants cannot call any admin challenge endpoint.
        self.assertEqual(self.alpha_client.get("/api/v1/admin/challenges/").status_code, 403)
        self.assertEqual(
            self.alpha_client.get("/api/v1/admin/challenge-categories/").status_code,
            403,
        )
        self.assertEqual(
            self.alpha_client.get(f"/api/v1/admin/challenges/{self.challenge.pk}/activity/").status_code,
            403,
        )
        denied_patch = self.patch_participant(
            self.alpha_client,
            f"/api/v1/admin/challenges/{self.challenge.pk}/",
            {"fixed_points": 999},
        )
        self.assertEqual(denied_patch.status_code, 403)
        denied_create = self.api_post(
            self.alpha_client,
            "/api/v1/admin/challenges/",
            {"event_id": self.event.pk, "title": "Denied"},
        )
        self.assertEqual(denied_create.status_code, 403)

        # Activity reflects real solves after admin edits.
        self.api_post(
            self.alpha_client,
            f"/api/v1/competition/challenges/{self.challenge.pk}/start/",
            {},
        )
        self.api_post(
            self.alpha_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": FLAG_ROT13},
        )
        activity = self.admin.get(f"/api/v1/admin/challenges/{self.challenge.pk}/activity/").json()
        self.assertEqual(activity["solve_count"], 1)
        self.assertEqual(activity["submission_counts"]["correct"], 1)
        self.assertEqual([row["username"] for row in activity["solvers"]], ["alpha"])
        self.assertTrue(activity["solvers"][0]["first_blood"])
        self.assertEqual(activity["solvers"][0]["points"], 190)
        self.assertEqual(activity["first_blood"]["username"], "alpha")

    @override_settings(SUBMISSION_RATE_LIMIT_PER_MINUTE=1000)
    def test_every_seeded_flag_is_accepted_and_awards_configured_points(self):
        from apps.challenges.management.commands.seed_challenges import CHALLENGES

        wrong = self.api_post(
            self.alpha_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": "FLAG{DEFINITELY_NOT_THE_ANSWER}"},
        )
        self.assertEqual(wrong.status_code, 409, wrong.content)
        self.assertEqual(wrong.json()["error"]["code"], "CHALLENGE_NOT_STARTED")

        expected_total = 0
        for item in CHALLENGES:
            challenge = Challenge.objects.get(event=self.event, slug=item["slug"])
            self.api_post(self.alpha_client, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
            response = self.api_post(
                self.alpha_client,
                "/api/v1/competition/submissions/",
                {"challenge_id": challenge.pk, "flag": item["flag"]},
            )
            self.assertEqual(response.status_code, 200, (item["slug"], response.content))
            body = response.json()
            self.assertTrue(body["correct"], item["slug"])
            self.assertFalse(body["duplicate"], item["slug"])
            self.assertTrue(body["first_blood"], item["slug"])
            self.assertEqual(body["first_blood_bonus"], item["first_blood_bonus"], item["slug"])
            self.assertEqual(body["points_awarded"], item["points"] + item["first_blood_bonus"], item["slug"])
            expected_total += item["points"] + item["first_blood_bonus"]

        self.assertEqual(Solve.objects.filter(event=self.event, user=self.alpha).count(), 50)
        self.assertEqual(ScoreLedger.objects.filter(event=self.event, user=self.alpha).count(), 100)
        leaderboard = self.alpha_client.get(f"/api/v1/competition/leaderboard/?event={self.event.slug}").json()
        mine = next(row for row in leaderboard["leaderboard"]["results"] if row["username"] == "alpha")
        self.assertEqual(mine["points"], expected_total)
        self.assertEqual(mine["solves"], 50)
        self.assertEqual(mine["first_bloods"], 50)

        duplicate = self.api_post(
            self.alpha_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge.pk, "flag": FLAG_ROT13},
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.content)
        self.assertEqual(duplicate.json()["error"]["code"], "CHALLENGE_ALREADY_SOLVED")
        self.assertEqual(Solve.objects.filter(event=self.event, user=self.alpha).count(), 50)
        self.assertEqual(ScoreLedger.objects.filter(event=self.event, user=self.alpha).count(), 100)

    def test_attachment_downloads_work_for_participants(self):
        challenge = Challenge.objects.get(event=self.event, slug="header-archaeologist")
        listing = self.alpha_client.get(f"/api/v1/competition/challenges/{challenge.pk}/attachments/")
        # Before starting, the challenge file listing is protected.
        self.assertEqual(listing.status_code, 409, listing.content)
        self.assertEqual(listing.json()["error"]["code"], "CHALLENGE_NOT_STARTED")

        start = self.api_post(self.alpha_client, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
        self.assertEqual(start.status_code, 200, start.content)
        self.assertEqual(start.json()["status"], "RUNNING")
        self.assertIsNotNone(start.json()["started_at"])

        listing = self.alpha_client.get(f"/api/v1/competition/challenges/{challenge.pk}/attachments/")
        self.assertEqual(listing.status_code, 200, listing.content)
        attachments = listing.json()["results"]
        self.assertTrue(attachments)
        for attachment in attachments:
            download = self.alpha_client.get(
                f"/api/v1/competition/challenges/{challenge.pk}/attachments/{attachment['id']}/"
            )
            self.assertEqual(download.status_code, 200, attachment)
            self.assertGreater(len(b"".join(download.streaming_content)), 0)

    def test_files_and_flags_require_an_active_attempt(self):
        challenge = Challenge.objects.get(event=self.event, slug="header-archaeologist")
        attachment = challenge.attachments.filter(removed_at__isnull=True).first()
        self.assertIsNotNone(attachment)

        # A participant who has not started the challenge cannot see its attachments.
        no_attempt = self.alpha_client.get(f"/api/v1/competition/challenges/{challenge.pk}/attachments/")
        self.assertEqual(no_attempt.status_code, 409, no_attempt.content)
        self.assertEqual(no_attempt.json()["error"]["code"], "CHALLENGE_NOT_STARTED")

        direct = self.alpha_client.get(
            f"/api/v1/competition/challenges/{challenge.pk}/attachments/{attachment.pk}/"
        )
        self.assertEqual(direct.status_code, 409, direct.content)
        self.assertEqual(direct.json()["error"]["code"], "CHALLENGE_NOT_STARTED")

        # Flag submission is also gated.
        wrong = self.api_post(
            self.alpha_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "wrong"},
        )
        self.assertEqual(wrong.status_code, 409, wrong.content)
        self.assertEqual(wrong.json()["error"]["code"], "CHALLENGE_NOT_STARTED")

        # Starting the challenge opens both downloads and submissions.
        self.api_post(self.alpha_client, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
        self.assertEqual(
            self.alpha_client.get(f"/api/v1/competition/challenges/{challenge.pk}/attachments/").status_code,
            200,
        )
        self.assertEqual(
            self.alpha_client.get(
                f"/api/v1/competition/challenges/{challenge.pk}/attachments/{attachment.pk}/"
            ).status_code,
            200,
        )

    def test_starting_twice_does_not_reset_the_timer(self):
        challenge = Challenge.objects.get(event=self.event, slug="layers-of-welcome")
        first = self.api_post(self.alpha_client, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
        self.assertEqual(first.status_code, 200, first.content)
        first_started = first.json()["started_at"]

        second = self.api_post(self.alpha_client, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
        self.assertEqual(second.status_code, 200, second.content)
        self.assertEqual(second.json()["started_at"], first_started)
        self.assertEqual(second.json()["status"], "RUNNING")
