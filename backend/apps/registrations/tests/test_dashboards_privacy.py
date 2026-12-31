import json

from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.events.models import Event
from apps.registrations.models import Registration
from apps.registrations.tests.helpers import Phase2TestMixin


class DashboardAndPrivacyTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(slug="dash-event")
        self.allocate(self.event, self.kiut, competitor_limit=5, guest_limit=5)
        self.challenger = self.make_participant(
            "challenger@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="PRIVATE/REG/001",
        )
        self.challenger.username = "shadow"
        self.challenger.full_name = "Secret Real Name"
        self.challenger.save(update_fields=["username", "full_name"])
        Registration.objects.create(
            event=self.event,
            user=self.challenger,
            university=self.kiut,
            audience="COMPETITOR",
            status="APPROVED",
            registration_number="PRIVATE/REG/001",
            registration_number_normalized="PRIVATE/REG/001",
        )
        self.guest = self.make_participant(
            "guest@example.ac.tz",
            category="GUEST",
            university=self.kiut,
            registration_number="GUEST/REG/002",
        )
        self.guest.username = "observer"
        self.guest.full_name = "Guest Real Name"
        self.guest.save(update_fields=["username", "full_name"])
        Registration.objects.create(
            event=self.event,
            user=self.guest,
            university=self.kiut,
            audience="GUEST",
            status="APPROVED",
            registration_number="GUEST/REG/002",
            registration_number_normalized="GUEST/REG/002",
        )
        self.opted_out = self.make_participant(
            "hidden@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="PRIVATE/REG/003",
        )
        self.opted_out.username = "hiddenplayer"
        self.opted_out.full_name = "Hidden Real Name"
        self.opted_out.public_listing_opt_out = True
        self.opted_out.save(update_fields=["username", "full_name", "public_listing_opt_out"])
        Registration.objects.create(
            event=self.event,
            user=self.opted_out,
            university=self.kiut,
            audience="COMPETITOR",
            status="APPROVED",
            registration_number="PRIVATE/REG/003",
            registration_number_normalized="PRIVATE/REG/003",
        )

    def test_challenger_dashboard_upcoming_and_active_states(self):
        client = self.participant_client(self.challenger)
        dashboard = client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        data = dashboard.json()
        self.assertEqual(data["role"], "CHALLENGER")
        self.assertEqual(data["username"], "shadow")
        self.assertTrue(data["approved"])
        self.assertEqual(data["competition_status"], "UPCOMING")
        self.assertNotIn("when the competition begins", data["dashboard_message"].lower())
        self.assertTrue(data["challenges"]["available"])
        self.assertEqual(data["challenges"]["message"], "Challenges are now available.")
        self.assertIsNotNone(data["countdown_target"])
        # Only eligible competitors are ranked; guests/attendees are excluded.
        self.assertEqual(len(data["leaderboard"]["results"]), 1)
        self.assertEqual({row["username"] for row in data["leaderboard"]["results"]}, {"shadow"})

        challenges = client.get("/api/v1/competition/challenges/")
        self.assertEqual(challenges.status_code, 200)
        self.assertTrue(challenges.json()["available"])
        self.assertEqual(challenges.json()["challenges"], [])
        # Challenges are playable before the event start date; a missing
        # challenge id is a validation error, not a date lock.
        early_submission = self.api_post(client, "/api/v1/competition/submissions/", {"flag": "x"})
        self.assertEqual(early_submission.status_code, 400)
        self.assertNotEqual(early_submission.json()["error"]["code"], "COMPETITION_NOT_ACTIVE")

        self.event.state = Event.State.ACTIVE
        self.event.started_at = timezone.now()
        self.event.save(update_fields=["state", "started_at"])
        dashboard = client.get("/api/v1/dashboard/").json()
        self.assertEqual(dashboard["competition_status"], "ACTIVE")
        self.assertTrue(dashboard["challenges"]["available"])
        self.assertIsNone(dashboard["countdown_target"])
        challenges = client.get("/api/v1/competition/challenges/")
        self.assertEqual(challenges.status_code, 200)
        self.assertTrue(challenges.json()["available"])

    def test_guest_dashboard_is_separate_and_guest_restrictions_enforced(self):
        client = self.participant_client(self.guest)
        dashboard = client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        data = dashboard.json()
        self.assertEqual(data["role"], "GUEST")
        self.assertEqual(data["username"], "observer")
        self.assertNotIn("challenges", data)
        self.assertNotIn("solve_history", data)
        self.assertNotIn("certificate", data)
        self.assertEqual(data["registration"]["audience"], "GUEST")
        self.assertIn("event", data)
        self.assertIn("ticket", data)
        self.assertIn("leaderboard", data)
        self.assertIn("announcements", data)

        # Guest endpoints are refused on the backend, even with a valid session.
        challenges = client.get("/api/v1/competition/challenges/")
        self.assertEqual(challenges.status_code, 403)
        self.assertEqual(challenges.json()["error"]["code"], "FORBIDDEN")
        self.assertNotIn("description", challenges.content.decode().lower())
        self.assertEqual(client.get("/api/v1/competition/challenges/1/").status_code, 403)
        self.assertEqual(client.get("/api/v1/competition/challenges/1/attachments/").status_code, 403)
        self.assertEqual(client.get("/api/v1/competition/hints/").status_code, 403)
        self.assertEqual(client.get("/api/v1/competition/challenges/1/hints/").status_code, 403)
        submission = self.api_post(client, "/api/v1/competition/submissions/", {"flag": "x"})
        self.assertEqual(submission.status_code, 403)

        # Activating the event does not unlock challenger features for a guest.
        self.event.state = Event.State.ACTIVE
        self.event.save(update_fields=["state"])
        self.assertEqual(client.get("/api/v1/competition/challenges/").status_code, 403)
        self.assertEqual(
            self.api_post(client, "/api/v1/competition/submissions/", {"flag": "x"}).status_code, 403
        )

    def test_public_results_use_usernames_only_and_respect_opt_out(self):
        public = APIClient().get(f"/api/v1/competition/public/?event={self.event.slug}")
        self.assertEqual(public.status_code, 200, public.content)
        data = public.json()
        usernames = {row["username"] for row in data["results"]}
        self.assertEqual(usernames, {"shadow"})
        self.assertNotIn("hiddenplayer", usernames)
        # Guests are not inserted into competitive standings.
        self.assertNotIn("observer", usernames)
        self.assertEqual(data["stats"]["approved_participants"], 2)
        self.assertEqual(data["stats"]["listed_participants"], 1)
        self.assertEqual(data["stats"]["hidden_participants"], 1)
        self.assertEqual(data["results"][0]["full_name"], "Secret Real Name")
        self.assertEqual(data["results"][0]["points"], 0)
        self.assertEqual(data["results"][0]["solves"], 0)
        dumped = json.dumps(data)
        for secret in (
            "Guest Real Name",
            "Hidden Real Name",
            "challenger@example.ac.tz",
            "guest@example.ac.tz",
            "PRIVATE/REG/001",
            "GUEST/REG/002",
        ):
            self.assertNotIn(secret, dumped)
        self.assertEqual(
            set(data["results"][0].keys()),
            {"rank", "username", "full_name", "avatar_url", "avatar_variant", "university", "points", "solves", "first_bloods"},
        )

        # A participant can opt out; they disappear from public standings.
        client = self.participant_client(self.challenger)
        updated = client.patch(
            "/api/v1/auth/preferences/",
            {"public_listing_opt_out": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        self.challenger.refresh_from_db()
        self.assertTrue(self.challenger.public_listing_opt_out)
        public = APIClient().get(f"/api/v1/competition/public/?event={self.event.slug}").json()
        self.assertEqual({row["username"] for row in public["results"]}, set())

        # Authorised administrators can still see legitimate identity data.
        admin = self.make_admin(email="approver@example.ac.tz", role=RoleName.REGISTRATION_APPROVER)
        admin_client = self.admin_client(admin)
        reg = Registration.objects.get(event=self.event, user=self.challenger)
        detail = admin_client.get(f"/api/v1/admin/registrations/{reg.pk}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["applicant"]["full_name"], "Secret Real Name")
        self.assertEqual(detail.json()["applicant"]["username"], "shadow")

    def test_onboarding_completion_persists_and_can_be_replayed(self):
        client = self.participant_client(self.challenger)
        dashboard = client.get("/api/v1/dashboard/").json()
        self.assertFalse(dashboard["onboarding"]["completed"])
        self.assertEqual(dashboard["onboarding"]["role"], "CHALLENGER")

        complete = self.api_post(client, "/api/v1/onboarding/complete/", {})
        self.assertEqual(complete.status_code, 200, complete.content)
        self.assertTrue(complete.json()["completed"])
        self.challenger.refresh_from_db()
        self.assertIsNotNone(self.challenger.onboarding_challenger_completed_at)
        self.assertIsNone(self.challenger.onboarding_guest_completed_at)
        self.assertTrue(client.get("/api/v1/dashboard/").json()["onboarding"]["completed"])

        replay = self.api_post(client, "/api/v1/onboarding/replay/", {})
        self.assertEqual(replay.status_code, 200)
        self.assertFalse(replay.json()["completed"])
        self.challenger.refresh_from_db()
        self.assertIsNone(self.challenger.onboarding_challenger_completed_at)
        self.assertFalse(client.get("/api/v1/dashboard/").json()["onboarding"]["completed"])

        # Guest onboarding state is separate.
        guest_client = self.participant_client(self.guest)
        guest_complete = self.api_post(guest_client, "/api/v1/onboarding/complete/", {})
        self.assertTrue(guest_complete.json()["completed"])
        self.assertEqual(guest_complete.json()["role"], "GUEST")
        self.guest.refresh_from_db()
        self.assertIsNotNone(self.guest.onboarding_guest_completed_at)
        self.assertIsNone(self.guest.onboarding_challenger_completed_at)

    def test_versioned_role_tour_state_persists_for_owner_only(self):
        client = self.participant_client(self.challenger)
        initial = client.get("/api/v1/onboarding/tour/?version=1")
        self.assertEqual(initial.status_code, 200, initial.content)
        self.assertEqual(
            initial.json(),
            {
                "role": "COMPETITOR",
                "version": "1",
                "completed": False,
                "dismissed": False,
                "started": False,
                "last_step": 0,
                "updated_at": None,
                "completed_at": None,
            },
        )

        saved = client.patch(
            "/api/v1/onboarding/tour/",
            {"version": "1", "started": True, "last_step": 4, "dismissed": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertTrue(saved.json()["dismissed"])
        self.assertEqual(saved.json()["last_step"], 4)
        self.assertIsNotNone(saved.json()["updated_at"])

        completed = client.patch(
            "/api/v1/onboarding/tour/",
            {"version": "1", "completed": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertTrue(completed.json()["completed"])
        self.assertFalse(completed.json()["dismissed"])
        self.assertIsNotNone(completed.json()["completed_at"])
        self.challenger.refresh_from_db()
        self.assertIsNotNone(self.challenger.onboarding_challenger_completed_at)

        # Another version and another role do not share state.
        next_version = client.get("/api/v1/onboarding/tour/?version=2").json()
        self.assertFalse(next_version["completed"])
        guest_client = self.participant_client(self.guest)
        guest_state = guest_client.get("/api/v1/onboarding/tour/?version=1").json()
        self.assertEqual(guest_state["role"], "GUEST")
        self.assertFalse(guest_state["completed"])

        # The client cannot choose another role or user id.
        forged = client.patch(
            "/api/v1/onboarding/tour/",
            {"version": "1", "completed": False, "role": "ADMIN", "user_id": self.guest.pk},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(forged.status_code, 200, forged.content)
        self.assertEqual(forged.json()["role"], "COMPETITOR")
        self.guest.refresh_from_db()
        self.assertEqual(self.guest.onboarding_tours, {})

        bad_version = client.get("/api/v1/onboarding/tour/?version=bad version!")
        self.assertEqual(bad_version.status_code, 400)
        bad_step = client.patch(
            "/api/v1/onboarding/tour/",
            {"version": "1", "last_step": -1},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(bad_step.status_code, 400)

    def test_administrator_tour_state_is_separate(self):
        admin = self.make_admin(email="tour-admin@example.ac.tz", role=RoleName.REGISTRATION_APPROVER)
        admin_client = self.admin_client(admin)
        initial = admin_client.get("/api/v1/onboarding/tour/?version=1")
        self.assertEqual(initial.status_code, 200, initial.content)
        self.assertEqual(initial.json()["role"], "ADMIN")
        saved = admin_client.patch(
            "/api/v1/onboarding/tour/",
            {"version": "1", "started": True, "last_step": 11},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(admin_client),
        )
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertEqual(saved.json()["last_step"], 11)
        admin.refresh_from_db()
        self.assertIn("ADMIN", admin.onboarding_tours)

    def test_pending_challenger_is_not_shown_unavailable_challenges_as_solvable(self):
        pending = self.make_participant(
            "pending@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="PENDING/001",
        )
        pending.account_status = User.AccountStatus.PENDING_VERIFICATION
        pending.username = "pendingplayer"
        pending.save(update_fields=["account_status", "username"])
        Registration.objects.create(
            event=self.event,
            user=pending,
            university=self.kiut,
            audience="COMPETITOR",
            status="REJECTED",
            registration_number="PENDING/001",
            registration_number_normalized="PENDING/001",
        )
        client = self.participant_client(pending)
        dashboard = client.get("/api/v1/dashboard/").json()
        self.assertFalse(dashboard["approved"])
        self.assertFalse(dashboard["challenges"]["available"])
        self.assertTrue(dashboard["challenges"]["items"] == [])
        self.assertEqual(client.get("/api/v1/competition/challenges/").status_code, 403)
