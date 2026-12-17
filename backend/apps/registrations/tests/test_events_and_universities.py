from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APITestCase

from apps.accounts.models import User
from apps.accounts.roles import PermissionCode, RoleName
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.events.services import create_event, transition_event
from apps.registrations import services as registration_services
from apps.registrations.models import RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.universities.models import University, UniversityAllocation


class EventManagementTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.other = self.make_university("UDSM", "University of Dar es Salaam")
        self.super_admin = self.make_admin(
            email="super@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True
        )
        self.client = self.admin_client(self.super_admin)

    def test_admin_creates_event_with_default_allocations_and_audit(self):
        response = self.api_post(
            self.client,
            "/api/v1/admin/events/",
            self.event_payload(
                name="  KIUT Cyber CTF 2026  ",
                slug="",
                description="Flags and defence.",
                rules_text="Individual competition.",
                competitor_capacity=100,
                guest_capacity=50,
            ),
        )
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual(body["name"], "KIUT Cyber CTF 2026")
        self.assertEqual(body["slug"], "kiut-cyber-ctf-2026")
        self.assertEqual(body["state"], Event.State.DRAFT)
        self.assertEqual(body["created_by"]["id"], self.super_admin.pk)
        self.assertEqual(body["competitor_capacity"], 100)
        self.assertEqual(body["guest_capacity"], 50)

        event = Event.objects.get(pk=body["id"])
        allocations = {item.university_id: item for item in UniversityAllocation.objects.filter(event=event)}
        self.assertEqual(allocations[self.kiut.pk].competitor_limit, 5)
        self.assertIsNone(allocations[self.kiut.pk].guest_limit)
        self.assertEqual(allocations[self.other.pk].competitor_limit, 5)
        self.assertEqual(allocations[self.other.pk].guest_limit, 10)
        self.assertTrue(AuditLog.objects.filter(action_code="event.created", target_id=str(event.pk)).exists())

    def test_invalid_event_date_sequences_are_rejected(self):
        now = timezone.now()
        bad = self.event_payload(
            slug="bad-dates",
            registration_opens_at=(now + timedelta(days=2)).isoformat(),
            registration_closes_at=(now + timedelta(days=1)).isoformat(),
            starts_at=(now - timedelta(days=1)).isoformat(),
            ends_at=(now - timedelta(days=2)).isoformat(),
        )
        response = self.api_post(self.client, "/api/v1/admin/events/", bad)
        self.assertEqual(response.status_code, 400, response.content)
        fields = response.json()["error"]["details"]["fields"]
        self.assertIn("registration_closes_at", fields)
        self.assertIn("starts_at", fields)
        self.assertIn("ends_at", fields)

        ok = self.api_post(self.client, "/api/v1/admin/events/", self.event_payload(slug="ok-event"))
        self.assertEqual(ok.status_code, 201)
        event_id = ok.json()["id"]
        patch = self.client.patch(
            f"/api/v1/admin/events/{event_id}/",
            {"starts_at": (now + timedelta(days=8)).isoformat(), "ends_at": (now + timedelta(days=4)).isoformat()},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(patch.status_code, 400)
        self.assertIn("ends_at", patch.json()["error"]["details"]["fields"])

    def test_event_permissions_are_enforced(self):
        competitor = self.make_participant("competitor@example.ac.tz")
        competitor_client = self.participant_client(competitor)
        response = self.api_post(competitor_client, "/api/v1/admin/events/", self.event_payload(slug="denied"))
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "FORBIDDEN")

        auditor = self.make_admin(email="auditor@example.ac.tz", role=RoleName.AUDITOR)
        auditor_client = self.admin_client(auditor)
        denied = self.api_post(auditor_client, "/api/v1/admin/events/", self.event_payload(slug="denied-2"))
        self.assertEqual(denied.status_code, 403)

    def test_event_lifecycle_transitions_are_validated(self):
        response = self.api_post(self.client, "/api/v1/admin/events/", self.event_payload(slug="lifecycle"))
        self.assertEqual(response.status_code, 201)
        event_id = response.json()["id"]

        published = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "PUBLISHED"}
        )
        self.assertEqual(published.status_code, 200, published.content)
        self.assertEqual(published.json()["state"], Event.State.PUBLISHED)
        self.assertEqual(published.json()["previous_state"], Event.State.DRAFT)

        opened = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "REGISTRATION_OPEN"}
        )
        self.assertEqual(opened.status_code, 200, opened.content)
        self.assertEqual(opened.json()["state"], Event.State.REGISTRATION_OPEN)

        invalid = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "ACTIVE"}
        )
        self.assertEqual(invalid.status_code, 409)
        self.assertEqual(invalid.json()["error"]["code"], "INVALID_TRANSITION")

        closed = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "REGISTRATION_CLOSED"}
        )
        self.assertEqual(closed.status_code, 200, closed.content)

        # The configured start is in the future; an explicit reason starts early.
        early = self.api_post(
            self.client,
            f"/api/v1/admin/events/{event_id}/transitions/",
            {"to_state": "ACTIVE", "reason": "Start early for the opening ceremony"},
        )
        self.assertEqual(early.status_code, 200, early.content)
        self.assertEqual(early.json()["state"], Event.State.ACTIVE)

        frozen = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "FROZEN"}
        )
        self.assertEqual(frozen.status_code, 200, frozen.content)
        self.assertEqual(frozen.json()["state"], Event.State.FROZEN)

        active_again = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "ACTIVE"}
        )
        self.assertEqual(active_again.status_code, 200, active_again.content)

        completed = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "COMPLETED"}
        )
        self.assertEqual(completed.status_code, 200, completed.content)
        archived = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "ARCHIVED"}
        )
        self.assertEqual(archived.status_code, 200, archived.content)
        terminal = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "DRAFT"}
        )
        self.assertEqual(terminal.status_code, 409)
        self.assertTrue(
            AuditLog.objects.filter(action_code="event.transitioned", event_id=event_id).count() >= 7
        )

    def test_publish_unpublish_and_registration_open_guards(self):
        now = timezone.now()
        future = self.api_post(
            self.client,
            "/api/v1/admin/events/",
            self.event_payload(
                slug="future-open",
                registration_opens_at=(now + timedelta(hours=2)).isoformat(),
                registration_closes_at=(now + timedelta(days=2)).isoformat(),
            ),
        )
        event_id = future.json()["id"]
        self.api_post(self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "PUBLISHED"})
        blocked = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "REGISTRATION_OPEN"}
        )
        self.assertEqual(blocked.status_code, 422)
        self.assertEqual(blocked.json()["error"]["code"], "TRANSITION_GUARD_FAILED")

        unpublish = self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "DRAFT"}
        )
        self.assertEqual(unpublish.status_code, 200)
        self.assertEqual(unpublish.json()["state"], Event.State.DRAFT)

    def test_scoreboard_freeze_is_independent_of_event_lifecycle(self):
        response = self.api_post(self.client, "/api/v1/admin/events/", self.event_payload(slug="scoreboard"))
        event_id = response.json()["id"]
        patch = self.client.patch(
            f"/api/v1/admin/events/{event_id}/",
            {"scoreboard_freeze_enabled": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(patch.status_code, 200, patch.content)
        self.assertEqual(patch.json()["state"], Event.State.DRAFT)
        self.assertTrue(patch.json()["scoreboard_freeze_enabled"])

        # Lifecycle FROZEN does not require the scoreboard freeze flag.
        self.api_post(self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "PUBLISHED"})
        self.api_post(self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "REGISTRATION_OPEN"})
        self.api_post(self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "REGISTRATION_CLOSED"})
        self.api_post(
            self.client, f"/api/v1/admin/events/{event_id}/transitions/", {"to_state": "ACTIVE", "reason": "Early"}
        )
        self.client.patch(
            f"/api/v1/admin/events/{event_id}/",
            {"scoreboard_freeze_enabled": False},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        # Editing is blocked in ACTIVE; use a fresh event to prove FROZEN works with the flag off.
        second = self.api_post(self.client, "/api/v1/admin/events/", self.event_payload(slug="scoreboard-2"))
        second_id = second.json()["id"]
        self.api_post(self.client, f"/api/v1/admin/events/{second_id}/transitions/", {"to_state": "PUBLISHED"})
        self.api_post(self.client, f"/api/v1/admin/events/{second_id}/transitions/", {"to_state": "REGISTRATION_OPEN"})
        self.api_post(self.client, f"/api/v1/admin/events/{second_id}/transitions/", {"to_state": "REGISTRATION_CLOSED"})
        self.api_post(
            self.client,
            f"/api/v1/admin/events/{second_id}/transitions/",
            {"to_state": "ACTIVE", "reason": "Early"},
        )
        frozen = self.api_post(self.client, f"/api/v1/admin/events/{second_id}/transitions/", {"to_state": "FROZEN"})
        self.assertEqual(frozen.status_code, 200, frozen.content)
        self.assertEqual(frozen.json()["state"], Event.State.FROZEN)
        self.assertFalse(frozen.json()["scoreboard_freeze_enabled"])

    def test_university_management_duplicates_deactivation_and_statistics(self):
        created = self.api_post(
            self.client,
            "/api/v1/admin/universities/",
            {"name": "  University of Arusha  ", "short_name": " uoa ", "type": "OTHER"},
        )
        self.assertEqual(created.status_code, 201, created.content)
        university_id = created.json()["id"]
        self.assertEqual(created.json()["short_name"], "UOA")
        self.assertEqual(created.json()["name"], "University of Arusha")
        self.assertTrue(AuditLog.objects.filter(action_code="university.created").exists())

        duplicate_short = self.api_post(
            self.client,
            "/api/v1/admin/universities/",
            {"name": "Another Name", "short_name": "uoa", "type": "OTHER"},
        )
        self.assertEqual(duplicate_short.status_code, 409)
        self.assertEqual(duplicate_short.json()["error"]["code"], "DUPLICATE_UNIVERSITY")

        duplicate_name = self.api_post(
            self.client,
            "/api/v1/admin/universities/",
            {"name": "university of arusha", "short_name": "ARU", "type": "OTHER"},
        )
        self.assertEqual(duplicate_name.status_code, 409)

        deactivate = self.client.patch(
            f"/api/v1/admin/universities/{university_id}/",
            {"active": False},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(deactivate.status_code, 200, deactivate.content)
        self.assertFalse(deactivate.json()["active"])

        self.client.patch(
            f"/api/v1/admin/universities/{university_id}/",
            {"active": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        event = self.make_event(slug="university-stat")
        university = University.objects.get(pk=university_id)
        self.allocate(event, university, competitor_limit=5, guest_limit=10)
        applicant = self.make_participant(
            "uoa@example.ac.tz", university=university, registration_number="UOA/001"
        )
        registration = registration_services.submit_application(applicant, event.slug)

        stats = self.client.get(f"/api/v1/admin/universities/{university_id}/statistics/")
        self.assertEqual(stats.status_code, 200, stats.content)
        self.assertEqual(stats.json()["totals"]["applications"], 1)
        self.assertEqual(stats.json()["events"][0]["pending_reviews"], 1)

        blocked = self.client.patch(
            f"/api/v1/admin/universities/{university_id}/",
            {"active": False},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(blocked.json()["error"]["code"], "UNIVERSITY_HAS_RESERVATIONS")

    def test_default_quotas_per_event_override_and_force_below_reserved(self):
        event = self.make_event(slug="quota-event")
        allocations = self.client.get(f"/api/v1/admin/events/{event.pk}/allocations/")
        self.assertEqual(allocations.status_code, 200, allocations.content)
        by_short = {item["university"]["short_name"]: item for item in allocations.json()["results"]}
        self.assertEqual(by_short["KIUT"]["competitor_limit"], 5)
        self.assertIsNone(by_short["KIUT"]["guest_limit"])
        self.assertTrue(by_short["KIUT"]["guest_unlimited"])
        self.assertEqual(by_short["UDSM"]["competitor_limit"], 5)
        self.assertEqual(by_short["UDSM"]["guest_limit"], 10)

        changed = self.client.patch(
            f"/api/v1/admin/events/{event.pk}/allocations/{self.other.pk}/",
            {"guest_limit": None, "competitor_limit": 7, "reason": "More seats"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(changed.status_code, 200, changed.content)
        self.assertIsNone(changed.json()["guest_limit"])
        self.assertEqual(changed.json()["competitor_limit"], 7)
        self.assertTrue(AuditLog.objects.filter(action_code="allocation.updated", event_id=event.pk).exists())

        applicant = self.make_participant("quota@example.ac.tz", university=self.kiut, registration_number="KIUT/Q1")
        registration = registration_services.submit_application(applicant, event.slug)
        refused = self.client.patch(
            f"/api/v1/admin/events/{event.pk}/allocations/{self.kiut.pk}/",
            {"competitor_limit": 0},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.json()["error"]["code"], "ALLOCATION_BELOW_RESERVED")

        missing_reason = self.client.patch(
            f"/api/v1/admin/events/{event.pk}/allocations/{self.kiut.pk}/",
            {"competitor_limit": 0, "force": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(missing_reason.status_code, 400)

        forced = self.client.patch(
            f"/api/v1/admin/events/{event.pk}/allocations/{self.kiut.pk}/",
            {"competitor_limit": 0, "force": True, "reason": "Emergency adjustment"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(forced.status_code, 200, forced.content)
        self.assertEqual(forced.json()["competitor_limit"], 0)
        self.assertEqual(forced.json()["competitor_reserved"], 1)

        registration_services.cancel_registration(applicant, registration.pk)
        allocations_after = self.client.get(f"/api/v1/admin/events/{event.pk}/allocations/")
        kiut_after = next(
            item for item in allocations_after.json()["results"] if item["university"]["short_name"] == "KIUT"
        )
        self.assertEqual(kiut_after["competitor_reserved"], 0)
        self.assertEqual(kiut_after["competitor_released"], 1)

    def test_event_statistics_endpoint(self):
        event = self.make_event(slug="stats-event")
        applicant = self.make_participant("stats@example.ac.tz", university=self.kiut, registration_number="KIUT/S1")
        registration_services.submit_application(applicant, event.slug)
        response = self.client.get(f"/api/v1/admin/events/{event.pk}/statistics/")
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertEqual(body["total_applications"], 1)
        self.assertEqual(body["pending_reviews"], 1)
        self.assertEqual(body["status_counts"][RegistrationStatus.UNDER_REVIEW], 1)
        self.assertEqual(body["approved"], 0)

    def test_transition_permission_is_required(self):
        event = self.make_event(state=Event.State.DRAFT, slug="transition-perm")
        manager_only_configure = self.make_admin(email="configure@example.ac.tz", role=RoleName.AUDITOR)
        # Grant only event.configure individually; no event.transition.
        from apps.accounts.models import PermissionGrant

        PermissionGrant.objects.create(
            user=manager_only_configure, permission_code=PermissionCode.EVENT_CONFIGURE, reason="test"
        )
        client = self.admin_client(manager_only_configure)
        response = self.api_post(
            client, f"/api/v1/admin/events/{event.pk}/transitions/", {"to_state": "PUBLISHED"}
        )
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "FORBIDDEN")
