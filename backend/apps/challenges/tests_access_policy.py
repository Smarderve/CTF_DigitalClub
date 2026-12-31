from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import PermissionGrant, User
from apps.accounts.roles import RoleName
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import PARTICIPANT_PASSWORD, Phase2TestMixin
from apps.submissions.models import Solve


class CompetitorChallengeAccessPolicyTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="kiut-cyber-competition")
        self.allocate(self.event, self.kiut, competitor_limit=30, guest_limit=30)
        self.manager = self.make_admin("access.manager@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        PermissionGrant.objects.create(
            user=self.manager, permission_code="challenge.flag", reason="challenge access test"
        )
        self.manager.clear_permission_cache()
        self.manager_client = self.admin_client(self.manager)
        self.challenge_id, self.attachment_id = self.create_published_challenge()
        self.draft_challenge_id = self.create_draft_challenge()

    def create_challenge(self, *, title="Access Warmup", flag="flag{access_test}", publish=True):
        response = self.api_post(
            self.manager_client,
            "/api/v1/admin/challenges/",
            {
                "event_id": self.event.pk,
                "title": title,
                "description": "Published challenge description",
                "category": "Web",
                "difficulty": "EASY",
                "points_mode": "FIXED",
                "fixed_points": 100,
                "initial_points": 500,
                "minimum_points": 100,
                "decay_span": 10,
            },
        )
        self.assertEqual(response.status_code, 201, response.content)
        challenge_id = response.json()["id"]
        flag_response = self.api_post(
            self.manager_client,
            f"/api/v1/admin/challenges/{challenge_id}/flag/",
            {"flag": flag, "reason": "test setup"},
        )
        self.assertEqual(flag_response.status_code, 200, flag_response.content)
        if publish:
            published = self.manager_client.patch(
                f"/api/v1/admin/challenges/{challenge_id}/",
                {"state": "PUBLISHED"},
                format="json",
                HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
            )
            self.assertEqual(published.status_code, 200, published.content)
        return challenge_id

    def create_published_challenge(self):
        challenge_id = self.create_challenge()
        hint = self.api_post(
            self.manager_client,
            f"/api/v1/admin/challenges/{challenge_id}/hints/",
            {"order": 1, "title": "Access hint", "body": "Unlockable hint body", "released": True},
        )
        self.assertEqual(hint.status_code, 201, hint.content)
        upload = self.manager_client.post(
            f"/api/v1/admin/challenges/{challenge_id}/attachments/",
            {"file": SimpleUploadedFile("handout.txt", b"challenge material", content_type="text/plain")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.manager_client),
        )
        self.assertEqual(upload.status_code, 201, upload.content)
        return challenge_id, upload.json()["id"]

    def create_draft_challenge(self):
        return self.create_challenge(title="Secret Draft", flag="flag{draft_only}", publish=False)

    def make_competitor(
        self,
        email,
        username,
        registration_status=RegistrationStatus.UNDER_REVIEW,
        *,
        category="COMPETITOR",
        audience="COMPETITOR",
        account_status=User.AccountStatus.ACTIVE,
    ):
        user = self.make_participant(
            email,
            category=category,
            university=self.kiut,
            registration_number="" if category == "GUEST" else f"REG/{username}",
        )
        user.username = username
        user.account_status = account_status
        user.save(update_fields=["username", "account_status"])
        Registration.objects.create(
            event=self.event,
            user=user,
            university=self.kiut,
            audience=audience,
            status=registration_status,
            registration_number="" if category == "GUEST" else f"REG/{username}",
            registration_number_normalized="" if category == "GUEST" else f"REG/{username}",
        )
        return user

    def start_and_submit(self, client, *, flag="flag{access_test}"):
        started = self.api_post(client, f"/api/v1/competition/challenges/{self.challenge_id}/start/", {})
        self.assertEqual(started.status_code, 200, started.content)
        submitted = self.api_post(
            client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge_id, "flag": flag},
        )
        self.assertEqual(submitted.status_code, 200, submitted.content)
        self.assertTrue(submitted.json()["correct"])
        return submitted.json()

    def test_existing_pending_competitor_can_open_hints_files_and_submit_flags(self):
        pending = self.make_competitor("pending@example.ac.tz", "pending_player", RegistrationStatus.UNDER_REVIEW)
        client = self.participant_client(pending)

        dashboard = client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        body = dashboard.json()
        self.assertFalse(body["approved"])
        self.assertTrue(body["challenge_access"])
        self.assertTrue(body["challenges"]["available"])
        self.assertEqual(body["dashboard_message"], "Compete, submit flags and track your progress.")

        listing = client.get(f"/api/v1/competition/challenges/?event={self.event.slug}")
        self.assertEqual(listing.status_code, 200, listing.content)
        self.assertTrue(listing.json()["available"])
        ids = {item["id"] for item in listing.json()["challenges"]}
        self.assertIn(self.challenge_id, ids)
        self.assertNotIn(self.draft_challenge_id, ids)

        detail = client.get(f"/api/v1/competition/challenges/{self.challenge_id}/")
        self.assertEqual(detail.status_code, 200, detail.content)
        self.assertEqual(detail.json()["description"], "Published challenge description")
        self.assertNotIn("flag{access_test}", detail.content.decode())

        hint = self.api_post(
            client,
            f"/api/v1/competition/challenges/{self.challenge_id}/hints/{detail.json()['hints'][0]['id']}/",
            {},
        )
        self.assertEqual(hint.status_code, 200, hint.content)
        self.assertEqual(hint.json()["body"], "Unlockable hint body")

        started = self.api_post(client, f"/api/v1/competition/challenges/{self.challenge_id}/start/", {})
        self.assertEqual(started.status_code, 200, started.content)
        download = client.get(
            f"/api/v1/competition/challenges/{self.challenge_id}/attachments/{self.attachment_id}/"
        )
        self.assertEqual(download.status_code, 200)
        self.assertEqual(b"".join(download.streaming_content), b"challenge material")

        submitted = self.api_post(
            client,
            "/api/v1/competition/submissions/",
            {"challenge_id": self.challenge_id, "flag": "flag{access_test}"},
        )
        self.assertEqual(submitted.status_code, 200, submitted.content)
        self.assertTrue(submitted.json()["correct"])

        solved_detail = client.get(f"/api/v1/competition/challenges/{self.challenge_id}/").json()
        self.assertTrue(solved_detail["solved"])
        solved_listing = client.get(f"/api/v1/competition/challenges/?event={self.event.slug}").json()
        row = next(item for item in solved_listing["challenges"] if item["id"] == self.challenge_id)
        self.assertTrue(row["solved"])

        progress = client.get("/api/v1/dashboard/").json()["performance"]
        self.assertEqual(progress["solved"], 1)
        self.assertGreaterEqual(progress["score"], 100)

        results = client.get(f"/api/v1/competition/challenges/{self.challenge_id}/results/")
        self.assertEqual(results.status_code, 200, results.content)
        self.assertIn("pending_player", {row["username"] for row in results.json()["results"]})

        pending.refresh_from_db()
        registration = Registration.objects.get(user=pending, event=self.event)
        self.assertEqual(pending.account_status, User.AccountStatus.ACTIVE)
        self.assertEqual(registration.status, RegistrationStatus.UNDER_REVIEW)

    def test_newly_registered_competitor_keeps_access_after_logout_and_login(self):
        client = APIClient()
        created = client.post(
            "/api/v1/auth/register/",
            {
                "audience": "COMPETITOR",
                "first_name": "New",
                "last_name": "Competitor",
                "username": "newcomer",
                "email": "newcomer@example.ac.tz",
                "phone_number": "+255 700 000 123",
                "password": "Long-Test-Password-2026",
                "password_confirm": "Long-Test-Password-2026",
                "consent": True,
                "university": self.kiut.pk,
            },
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()["application"]["status"], "UNDER_REVIEW")
        self.assertIn("review", created.json()["message"].lower())

        dashboard = client.get("/api/v1/dashboard/").json()
        self.assertFalse(dashboard["approved"])
        self.assertTrue(dashboard["challenge_access"])
        self.assertTrue(dashboard["challenges"]["available"])
        self.assertEqual(client.get("/api/v1/competition/challenges/").status_code, 200)
        self.assertEqual(client.get(f"/api/v1/competition/challenges/{self.challenge_id}/").status_code, 200)
        self.start_and_submit(client)

        logout = self.api_post(client, "/api/v1/auth/logout/", {})
        self.assertEqual(logout.status_code, 204, logout.content)

        fresh = APIClient()
        login = self.login(fresh, "newcomer", "Long-Test-Password-2026")
        self.assertEqual(login.status_code, 200, login.content)
        self.assertEqual(fresh.get("/api/v1/auth/session/").status_code, 200)
        logged_in_dashboard = fresh.get("/api/v1/dashboard/")
        self.assertEqual(logged_in_dashboard.status_code, 200, logged_in_dashboard.content)
        self.assertTrue(logged_in_dashboard.json()["challenge_access"])
        self.assertEqual(fresh.get("/api/v1/competition/challenges/").status_code, 200)
        detail = fresh.get(f"/api/v1/competition/challenges/{self.challenge_id}/")
        self.assertEqual(detail.status_code, 200, detail.content)
        self.assertTrue(detail.json()["solved"])
        self.assertEqual(Solve.objects.filter(user__username="newcomer", challenge_id=self.challenge_id).count(), 1)

    def test_approved_competitor_continues_to_access_and_submit(self):
        approved = self.make_competitor("approved@example.ac.tz", "approved_player", RegistrationStatus.APPROVED)
        client = self.participant_client(approved)
        self.assertTrue(client.get("/api/v1/dashboard/").json()["challenge_access"])
        self.assertEqual(client.get(f"/api/v1/competition/challenges/{self.challenge_id}/").status_code, 200)
        self.start_and_submit(client)

    def test_guest_and_suspended_accounts_remain_restricted(self):
        guest = self.make_competitor(
            "guest@example.ac.tz",
            "guest_viewer",
            RegistrationStatus.APPROVED,
            category="GUEST",
            audience="GUEST",
        )
        guest_client = self.participant_client(guest)
        guest_dashboard = guest_client.get("/api/v1/dashboard/").json()
        self.assertEqual(guest_dashboard["role"], "GUEST")
        self.assertNotIn("performance", guest_dashboard)
        self.assertNotIn("challenges", guest_dashboard)
        for response in (
            guest_client.get(f"/api/v1/competition/challenges/?event={self.event.slug}"),
            guest_client.get(f"/api/v1/competition/challenges/{self.challenge_id}/"),
            self.api_post(guest_client, f"/api/v1/competition/challenges/{self.challenge_id}/start/", {}),
            self.api_post(
                guest_client,
                "/api/v1/competition/submissions/",
                {"challenge_id": self.challenge_id, "flag": "flag{access_test}"},
            ),
        ):
            self.assertEqual(response.status_code, 403, response.content)

        suspended = self.make_competitor(
            "suspended@example.ac.tz",
            "suspended_player",
            RegistrationStatus.UNDER_REVIEW,
            account_status=User.AccountStatus.SUSPENDED,
        )
        anonymous = APIClient()
        login = self.login(anonymous, "suspended_player", PARTICIPANT_PASSWORD)
        self.assertEqual(login.status_code, 403, login.content)
        forced = APIClient()
        forced.force_authenticate(user=suspended)
        self.assertEqual(forced.get(f"/api/v1/competition/challenges/?event={self.event.slug}").status_code, 403)
        self.assertEqual(forced.get(f"/api/v1/competition/challenges/{self.challenge_id}/").status_code, 403)

    def test_unpublished_challenge_remains_unavailable(self):
        pending = self.make_competitor("draft@example.ac.tz", "draft_player", RegistrationStatus.UNDER_REVIEW)
        client = self.participant_client(pending)
        listing = client.get(f"/api/v1/competition/challenges/?event={self.event.slug}").json()
        self.assertNotIn(self.draft_challenge_id, {item["id"] for item in listing["challenges"]})
        self.assertEqual(
            client.get(f"/api/v1/competition/challenges/{self.draft_challenge_id}/").status_code, 404
        )
        self.assertEqual(
            self.api_post(client, f"/api/v1/competition/challenges/{self.draft_challenge_id}/start/", {}).status_code,
            404,
        )
        self.assertEqual(
            self.api_post(
                client,
                "/api/v1/competition/submissions/",
                {"challenge_id": self.draft_challenge_id, "flag": "flag{draft_only}"},
            ).status_code,
            404,
        )

    def test_registration_status_matrix_grants_and_denies_challenge_access(self):
        allowed_statuses = (
            RegistrationStatus.SUBMITTED,
            RegistrationStatus.SLOT_RESERVED,
            RegistrationStatus.UNDER_REVIEW,
            RegistrationStatus.APPROVED,
        )
        for index, status in enumerate(allowed_statuses):
            user = self.make_competitor(
                f"allowed-{index}@example.ac.tz", f"allowed_{index}", status
            )
            client = self.participant_client(user)
            response = client.get(f"/api/v1/competition/challenges/?event={self.event.slug}")
            self.assertEqual(response.status_code, 200, f"{status}: {response.content}")
            dashboard = client.get("/api/v1/dashboard/").json()
            self.assertTrue(dashboard["challenge_access"], status)

        blocked_statuses = (
            RegistrationStatus.REJECTED,
            RegistrationStatus.CANCELLED,
            RegistrationStatus.EXPIRED,
        )
        for index, status in enumerate(blocked_statuses):
            user = self.make_competitor(
                f"blocked-{index}@example.ac.tz", f"blocked_{index}", status
            )
            client = self.participant_client(user)
            response = client.get(f"/api/v1/competition/challenges/?event={self.event.slug}")
            self.assertEqual(response.status_code, 403, f"{status}: {response.content}")
            dashboard = client.get("/api/v1/dashboard/").json()
            self.assertFalse(dashboard["challenge_access"], status)
