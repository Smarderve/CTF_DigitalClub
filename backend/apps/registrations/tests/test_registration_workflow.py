from datetime import timedelta

from django.core.management import call_command
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.roles import RoleName
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.notifications.models import Notification
from apps.registrations import services
from apps.registrations.models import (
    Registration,
    RegistrationStatus,
    RegistrationTransition,
    RegistrationVerification,
)
from apps.registrations.tests.helpers import Phase2TestMixin, PARTICIPANT_PASSWORD
from apps.universities.models import UniversityAllocation
from common.exceptions import ApiError


class RegistrationWorkflowTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.other = self.make_university("UDSM", "University of Dar es Salaam")
        self.event = self.make_event(slug="ctf-2026")
        self.super_admin = self.make_admin(
            email="super@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True
        )
        self.verifier = self.make_admin(
            email="verifier@example.ac.tz", role=RoleName.REGISTRATION_VERIFIER, mfa_enabled=True
        )
        self.approver = self.make_admin(
            email="approver@example.ac.tz", role=RoleName.REGISTRATION_APPROVER, mfa_enabled=True
        )
        self.verifier_client = self.admin_client(self.verifier)
        self.approver_client = self.admin_client(self.approver)

    def _applicant(self, email: str, university=None, registration_number=None):
        return self.make_participant(
            email,
            university=university or self.kiut,
            registration_number=registration_number or f"KIUT/{email}",
        )

    def _approve(self, reg_id: int):
        response = self.api_post(
            self.approver_client,
            f"/api/v1/admin/registrations/{reg_id}/decision/",
            {"decision": "APPROVED", "reason": "Details checked"},
        )
        self.assertEqual(response.status_code, 200, response.content)
        return response

    def test_application_reserves_slot_and_creates_notifications_and_audit(self):
        applicant = self._applicant("app@example.ac.tz", registration_number="KIUT/APP/1")
        client = self.participant_client(applicant)

        events = client.get("/api/v1/events/")
        self.assertEqual(events.status_code, 200)
        self.assertEqual(events.json()["results"][0]["slug"], self.event.slug)

        availability = client.get(f"/api/v1/events/{self.event.slug}/availability/")
        self.assertEqual(availability.status_code, 200, availability.content)
        self.assertTrue(availability.json()["can_apply"])
        self.assertTrue(availability.json()["competitor_available"])

        created = self.api_post(client, "/api/v1/registrations/", {"event": self.event.slug})
        self.assertEqual(created.status_code, 201, created.content)
        body = created.json()
        self.assertEqual(body["status"], RegistrationStatus.UNDER_REVIEW)
        self.assertEqual(body["audience"], "COMPETITOR")
        self.assertEqual(body["university"]["short_name"], "KIUT")
        self.assertIsNotNone(body["review_deadline_at"])
        registration_id = body["id"]

        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        self.assertEqual(allocation.competitor_reserved, 1)
        self.event.refresh_from_db()
        self.assertEqual(self.event.competitor_reserved, 1)
        self.assertEqual(RegistrationTransition.objects.filter(registration_id=registration_id).count(), 2)
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.application_submitted", target_id=str(registration_id)).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.slot_reserved", target_id=str(registration_id)).exists()
        )
        kinds = set(
            Notification.objects.filter(user=applicant, event=self.event).values_list("kind", flat=True)
        )
        self.assertIn(Notification.Kind.APPLICATION_RECEIVED, kinds)
        self.assertIn(Notification.Kind.RESERVATION_CREATED, kinds)

        duplicate = self.api_post(client, "/api/v1/registrations/", {"event": self.event.slug})
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(duplicate.json()["error"]["code"], "DUPLICATE_REGISTRATION")

        mine = client.get("/api/v1/me/registrations/")
        self.assertEqual(mine.status_code, 200)
        self.assertEqual(mine.json()["count"], 1)

        owned = client.get(f"/api/v1/registrations/{registration_id}/")
        self.assertEqual(owned.status_code, 200)
        self.assertNotIn("verifications", owned.json())
        self.assertNotIn("notes", owned.json())

        other = self.participant_client(self._applicant("other@example.ac.tz"))
        hidden = other.get(f"/api/v1/registrations/{registration_id}/")
        self.assertEqual(hidden.status_code, 404)
        denied = other.get("/api/v1/admin/registrations/")
        self.assertEqual(denied.status_code, 403)

        notifications = client.get("/api/v1/notifications/")
        self.assertEqual(notifications.status_code, 200)
        self.assertEqual(notifications.json()["unread_count"], 2)
        first_notification = notifications.json()["results"][0]["id"]
        read = self.api_post(client, f"/api/v1/notifications/{first_notification}/read/", {})
        self.assertEqual(read.status_code, 200)
        self.assertTrue(read.json()["read"])
        read_all = self.api_post(client, "/api/v1/notifications/read-all/", {})
        self.assertEqual(read_all.status_code, 200)
        self.assertEqual(read_all.json()["unread_count"], 0)

    def test_registration_refused_outside_window_and_draft_hidden(self):
        applicant = self._applicant("window@example.ac.tz")
        client = self.participant_client(applicant)
        draft = self.make_event(state=Event.State.DRAFT, slug="draft-event")
        self.assertEqual(client.get(f"/api/v1/events/{draft.slug}/").status_code, 404)
        public_list = client.get("/api/v1/events/")
        self.assertNotIn("draft-event", [item["slug"] for item in public_list.json()["results"]])

        closed = self.make_event(
            slug="closed-window",
            state=Event.State.REGISTRATION_OPEN,
            registration_closes_at=timezone.now() - timedelta(minutes=1),
        )
        refused = self.api_post(client, "/api/v1/registrations/", {"event": closed.slug})
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.json()["error"]["code"], "REGISTRATION_NOT_OPEN")

        published = self.make_event(state=Event.State.PUBLISHED, slug="published-only")
        refused2 = self.api_post(client, "/api/v1/registrations/", {"event": published.slug})
        self.assertEqual(refused2.status_code, 409)
        self.assertEqual(refused2.json()["error"]["code"], "REGISTRATION_NOT_OPEN")

    def test_guest_limits_unlimited_and_capacity_flow(self):
        # KIUT guest capacity is unlimited and must not block at the default 10.
        kiut_event = self.make_event(slug="guest-kiut")
        for index in range(11):
            guest = self.make_participant(
                f"kiut-guest-{index}@example.ac.tz",
                category="GUEST",
                university=self.kiut,
                with_password=False,
            )
            services.submit_application(guest, kiut_event.slug)
        kiut_allocation = UniversityAllocation.objects.get(event=kiut_event, university=self.kiut)
        self.assertIsNone(kiut_allocation.guest_limit)
        self.assertEqual(kiut_allocation.guest_reserved, 11)

        # Another university defaults to 10 guest places.
        other_event = self.make_event(slug="guest-other")
        guests = []
        for index in range(10):
            guest = self.make_participant(
                f"other-guest-{index}@example.ac.tz",
                category="GUEST",
                university=self.other,
                with_password=False,
            )
            guests.append(guest)
            services.submit_application(guest, other_event.slug)
        eleventh = self.make_participant(
            "other-guest-10@example.ac.tz",
            category="GUEST",
            university=self.other,
            with_password=False,
        )
        with self.assertRaises(ApiError) as caught:
            services.submit_application(eleventh, other_event.slug)
        self.assertEqual(caught.exception.code, "ALL_CAPACITY_FULL")
        other_allocation = UniversityAllocation.objects.get(event=other_event, university=self.other)
        self.assertEqual(other_allocation.guest_limit, 10)
        self.assertEqual(other_allocation.guest_reserved, 10)

        # Competitor full offers the guest path when guest capacity exists.
        comp_event = self.make_event(slug="competitor-full")
        comp_allocation = UniversityAllocation.objects.get(event=comp_event, university=self.kiut)
        comp_allocation.competitor_limit = 1
        comp_allocation.save(update_fields=["competitor_limit"])
        first = self._applicant("comp-one@example.ac.tz", registration_number="KIUT/C1")
        second = self._applicant("comp-two@example.ac.tz", registration_number="KIUT/C2")
        services.submit_application(first, comp_event.slug)
        with self.assertRaises(ApiError) as caught:
            services.submit_application(second, comp_event.slug)
        self.assertEqual(caught.exception.code, "COMPETITOR_CAPACITY_FULL")
        self.assertTrue(caught.exception.details["guest_available"])

        comp_allocation.refresh_from_db()
        comp_allocation.guest_limit = 0
        comp_allocation.save(update_fields=["guest_limit"])
        with self.assertRaises(ApiError) as caught:
            services.submit_application(second, comp_event.slug)
        self.assertEqual(caught.exception.code, "ALL_CAPACITY_FULL")
        self.assertFalse(caught.exception.details["guest_available"])

        # Event-wide capacity is also enforced.
        cap_event = self.make_event(slug="event-cap", competitor_capacity=1)
        cap_allocation = UniversityAllocation.objects.get(event=cap_event, university=self.kiut)
        cap_allocation.competitor_limit = 5
        cap_allocation.save(update_fields=["competitor_limit"])
        one = self._applicant("event-cap-1@example.ac.tz", registration_number="KIUT/E1")
        two = self._applicant("event-cap-2@example.ac.tz", registration_number="KIUT/E2")
        services.submit_application(one, cap_event.slug)
        with self.assertRaises(ApiError) as caught:
            services.submit_application(two, cap_event.slug)
        self.assertIn(caught.exception.code, ("COMPETITOR_CAPACITY_FULL", "ALL_CAPACITY_FULL"))
        cap_event.refresh_from_db()
        self.assertEqual(cap_event.competitor_reserved, 1)
        self.assertEqual(
            Registration.objects.filter(event=cap_event, status__in=["SLOT_RESERVED", "UNDER_REVIEW", "APPROVED"]).count(),
            1,
        )

    def test_verification_decision_separation_self_approval_rejection_and_reapply(self):
        applicant = self._applicant("review@example.ac.tz", registration_number="KIUT/R1")
        client = self.participant_client(applicant)
        created = self.api_post(client, "/api/v1/registrations/", {"event": self.event.slug})
        registration_id = created.json()["id"]

        queue = self.verifier_client.get(
            "/api/v1/admin/registrations/",
            {"event": self.event.slug, "university": self.kiut.pk, "audience": "COMPETITOR", "status": "UNDER_REVIEW"},
        )
        self.assertEqual(queue.status_code, 200, queue.content)
        self.assertEqual(queue.json()["count"], 1)
        self.assertEqual(queue.json()["results"][0]["id"], registration_id)

        detail = self.verifier_client.get(f"/api/v1/admin/registrations/{registration_id}/")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["applicant"]["email"], "review@example.ac.tz")

        verified = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{registration_id}/verification/",
            {
                "verification_type": "IDENTITY",
                "outcome": "PASSED",
                "notes": "Internal note: student card matches",
            },
        )
        self.assertEqual(verified.status_code, 201, verified.content)
        self.assertEqual(verified.json()["registration"]["verification_status"], "VERIFIED")
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.verified", target_id=str(registration_id)).exists()
        )
        self.assertTrue(
            Notification.objects.filter(user=applicant, kind=Notification.Kind.VERIFICATION_COMPLETED).exists()
        )

        # Participant detail never exposes the internal verification note.
        owned = client.get(f"/api/v1/registrations/{registration_id}/")
        self.assertNotIn("Internal note", owned.content.decode())
        self.assertNotIn("verifications", owned.json())

        # Verifier cannot decide unless also granted registration.decide.
        denied = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{registration_id}/decision/",
            {"decision": "APPROVED"},
        )
        self.assertEqual(denied.status_code, 403)
        self.assertEqual(denied.json()["error"]["code"], "FORBIDDEN")

        approved = self._approve(registration_id)
        self.assertEqual(approved.json()["status"], "APPROVED")
        self.assertEqual(approved.json()["decided_by"]["id"], self.approver.pk)
        self.assertTrue(
            Notification.objects.filter(user=applicant, kind=Notification.Kind.APPLICATION_APPROVED).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.approved", target_id=str(registration_id)).exists()
        )
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        self.assertEqual(allocation.competitor_reserved, 1)

        # Self-approval is refused server-side.
        self_admin = self.make_participant(
            "self-admin@example.ac.tz",
            university=self.kiut,
            registration_number="KIUT/SA1",
            role=RoleName.REGISTRATION_APPROVER,
            mfa_enabled=True,
        )
        own_registration = services.submit_application(self_admin, self.event.slug)
        self_client = self.admin_client(self_admin, PARTICIPANT_PASSWORD)
        self_decision = self.api_post(
            self_client,
            f"/api/v1/admin/registrations/{own_registration.pk}/decision/",
            {"decision": "APPROVED"},
        )
        self.assertEqual(self_decision.status_code, 403)
        self.assertEqual(self_decision.json()["error"]["code"], "SELF_DECISION")

        # Rejection needs a reason, releases the slot and allows reapplication.
        second = self._applicant("reject@example.ac.tz", registration_number="KIUT/RJ1")
        second_client = self.participant_client(second)
        second_reg = self.api_post(second_client, "/api/v1/registrations/", {"event": self.event.slug}).json()
        rejected_no_reason = self.api_post(
            self.approver_client,
            f"/api/v1/admin/registrations/{second_reg['id']}/decision/",
            {"decision": "REJECTED"},
        )
        self.assertEqual(rejected_no_reason.status_code, 400)
        rejected = self.api_post(
            self.approver_client,
            f"/api/v1/admin/registrations/{second_reg['id']}/decision/",
            {"decision": "REJECTED", "reason": "Registration number could not be verified"},
        )
        self.assertEqual(rejected.status_code, 200, rejected.content)
        self.assertEqual(rejected.json()["status"], "REJECTED")
        self.assertTrue(rejected.json()["capacity_released"])
        allocation.refresh_from_db()
        # The first approved application and the self-admin's own pending application still hold seats.
        self.assertEqual(allocation.competitor_reserved, 2)
        self.assertTrue(
            Notification.objects.filter(user=second, kind=Notification.Kind.APPLICATION_REJECTED).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.rejected", target_id=str(second_reg["id"])).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.slot_released", target_id=str(second_reg["id"])).exists()
        )

        reapply = self.api_post(second_client, "/api/v1/registrations/", {"event": self.event.slug})
        self.assertEqual(reapply.status_code, 201, reapply.content)
        self.assertEqual(reapply.json()["status"], "UNDER_REVIEW")
        self.assertEqual(Registration.objects.filter(event=self.event, user=second).count(), 2)

    def test_more_information_request_notifies_and_is_visible_to_owner(self):
        applicant = self._applicant("info@example.ac.tz", registration_number="KIUT/I1")
        client = self.participant_client(applicant)
        registration_id = self.api_post(client, "/api/v1/registrations/", {"event": self.event.slug}).json()["id"]
        response = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{registration_id}/verification/",
            {
                "verification_type": "UNIVERSITY_ENROLMENT",
                "outcome": "MORE_INFORMATION_REQUESTED",
                "notes": "Upload a current enrolment letter.",
            },
        )
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["registration"]["verification_status"], "MORE_INFORMATION_REQUESTED")
        owned = client.get(f"/api/v1/registrations/{registration_id}/").json()
        self.assertEqual(owned["information_request"]["message"], "Upload a current enrolment letter.")
        self.assertTrue(
            Notification.objects.filter(user=applicant, kind=Notification.Kind.MORE_INFORMATION_REQUESTED).exists()
        )
        passed = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{registration_id}/verification/",
            {"verification_type": "UNIVERSITY_ENROLMENT", "outcome": "PASSED", "notes": "Enrolment letter accepted"},
        )
        self.assertEqual(passed.status_code, 201)
        owned = client.get(f"/api/v1/registrations/{registration_id}/").json()
        self.assertIsNone(owned["information_request"])

    def test_extension_is_bounded_audited_and_expiry_command_releases_and_warns(self):
        applicant = self._applicant("extend@example.ac.tz", registration_number="KIUT/EX1")
        client = self.participant_client(applicant)
        reg = self.api_post(client, "/api/v1/registrations/", {"event": self.event.slug}).json()
        original_deadline = Registration.objects.get(pk=reg["id"]).review_deadline_at

        missing = self.api_post(
            self.verifier_client, f"/api/v1/admin/registrations/{reg['id']}/extend/", {"reason": ""}
        )
        self.assertEqual(missing.status_code, 400)
        extended = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{reg['id']}/extend/",
            {"reason": "Verification delay"},
        )
        self.assertEqual(extended.status_code, 200, extended.content)
        stored = Registration.objects.get(pk=reg["id"])
        self.assertEqual(stored.review_deadline_at, original_deadline + timedelta(hours=48))
        self.assertEqual(stored.extension_count, 1)
        self.assertEqual(stored.extended_by_id, self.verifier.pk)
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.reservation_extended", target_id=str(reg["id"])).exists()
        )
        self.assertTrue(
            Notification.objects.filter(user=applicant, kind=Notification.Kind.RESERVATION_EXTENDED).exists()
        )
        second = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{reg['id']}/extend/",
            {"reason": "Another delay"},
        )
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json()["error"]["code"], "EXTENSION_LIMIT_REACHED")

        # The scheduled command expires stale reservations without a site visit.
        stale_user = self._applicant("expire@example.ac.tz", registration_number="KIUT/EXP1")
        stale_client = self.participant_client(stale_user)
        stale_reg = self.api_post(stale_client, "/api/v1/registrations/", {"event": self.event.slug}).json()
        Registration.objects.filter(pk=stale_reg["id"]).update(
            review_deadline_at=timezone.now() - timedelta(minutes=1)
        )
        call_command("process_registration_expiry")
        stored = Registration.objects.get(pk=stale_reg["id"])
        self.assertEqual(stored.status, RegistrationStatus.EXPIRED)
        self.assertTrue(stored.capacity_released)
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        self.assertEqual(allocation.competitor_reserved, 1)  # only the extended application remains held
        self.assertTrue(
            Notification.objects.filter(user=stale_user, kind=Notification.Kind.RESERVATION_EXPIRED).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.expired", target_id=str(stale_reg["id"])).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.slot_released", target_id=str(stale_reg["id"])).exists()
        )
        # Expired reservations can reapply while registration is open.
        reapply = self.api_post(stale_client, "/api/v1/registrations/", {"event": self.event.slug})
        self.assertEqual(reapply.status_code, 201, reapply.content)
        expired_extend = self.api_post(
            self.verifier_client,
            f"/api/v1/admin/registrations/{stale_reg['id']}/extend/",
            {"reason": "Too late"},
        )
        self.assertEqual(expired_extend.status_code, 409)
        self.assertEqual(expired_extend.json()["error"]["code"], "RESERVATION_EXPIRED")

        # Expiry warning notification is sent once.
        warn_user = self._applicant("warn@example.ac.tz", registration_number="KIUT/W1")
        warn_client = self.participant_client(warn_user)
        warn_reg = self.api_post(warn_client, "/api/v1/registrations/", {"event": self.event.slug}).json()
        Registration.objects.filter(pk=warn_reg["id"]).update(
            review_deadline_at=timezone.now() + timedelta(hours=2)
        )
        result = services.expire_stale_reservations(now=timezone.now())
        self.assertGreaterEqual(result["warnings_sent"], 1)
        self.assertTrue(
            Notification.objects.filter(user=warn_user, kind=Notification.Kind.RESERVATION_EXPIRING).exists()
        )
        second_run = services.expire_stale_reservations(now=timezone.now())
        self.assertEqual(second_run["warnings_sent"], 0)

    def test_cancellation_release_rules_before_and_after_event_start(self):
        # Cancellation before approval releases immediately and allows reapplication.
        first = self._applicant("cancel1@example.ac.tz", registration_number="KIUT/CN1")
        first_client = self.participant_client(first)
        first_reg = self.api_post(first_client, "/api/v1/registrations/", {"event": self.event.slug}).json()
        cancelled = self.api_post(
            first_client, f"/api/v1/registrations/{first_reg['id']}/cancel/", {"reason": "No longer available"}
        )
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        self.assertEqual(cancelled.json()["status"], "CANCELLED")
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        self.assertEqual(allocation.competitor_reserved, 0)
        stored = Registration.objects.get(pk=first_reg["id"])
        self.assertTrue(stored.capacity_released)
        self.assertEqual(stored.release_reason, "CANCELLED_BEFORE_DECISION")
        self.assertTrue(
            AuditLog.objects.filter(action_code="registration.slot_released", target_id=str(stored.pk)).exists()
        )
        self.assertTrue(
            Notification.objects.filter(user=first, kind=Notification.Kind.APPLICATION_CANCELLED).exists()
        )
        double = self.api_post(first_client, f"/api/v1/registrations/{first_reg['id']}/cancel/", {})
        self.assertEqual(double.status_code, 409)
        self.assertEqual(double.json()["error"]["code"], "NOT_CANCELLABLE")
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, 0)
        reapply = self.api_post(first_client, "/api/v1/registrations/", {"event": self.event.slug})
        self.assertEqual(reapply.status_code, 201, reapply.content)

        # Approved cancellation before event start releases the seat.
        second = self._applicant("cancel2@example.ac.tz", registration_number="KIUT/CN2")
        second_client = self.participant_client(second)
        second_reg = self.api_post(second_client, "/api/v1/registrations/", {"event": self.event.slug}).json()
        self._approve(second_reg["id"])
        allocation.refresh_from_db()
        before = allocation.competitor_reserved
        cancelled_approved = self.api_post(
            second_client, f"/api/v1/registrations/{second_reg['id']}/cancel/", {}
        )
        self.assertEqual(cancelled_approved.status_code, 200, cancelled_approved.content)
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, before - 1)
        stored = Registration.objects.get(pk=second_reg["id"])
        self.assertTrue(stored.capacity_released)
        self.assertEqual(stored.release_reason, "CANCELLED_BEFORE_START")

        # Approved cancellation after the event starts does not reallocate the seat.
        after_event = self.make_event(slug="after-start")
        third = self._applicant("cancel3@example.ac.tz", registration_number="KIUT/CN3")
        third_client = self.participant_client(third)
        third_reg = self.api_post(third_client, "/api/v1/registrations/", {"event": after_event.slug}).json()
        self._approve(third_reg["id"])
        Event.objects.filter(pk=after_event.pk).update(
            state=Event.State.ACTIVE,
            starts_at=timezone.now() - timedelta(hours=1),
            ends_at=timezone.now() + timedelta(hours=1),
        )
        after_allocation = UniversityAllocation.objects.get(event=after_event, university=self.kiut)
        self.assertEqual(after_allocation.competitor_reserved, 1)
        cancelled_after = self.api_post(
            third_client, f"/api/v1/registrations/{third_reg['id']}/cancel/", {}
        )
        self.assertEqual(cancelled_after.status_code, 200, cancelled_after.content)
        after_allocation.refresh_from_db()
        self.assertEqual(after_allocation.competitor_reserved, 1)
        stored = Registration.objects.get(pk=third_reg["id"])
        self.assertEqual(stored.status, RegistrationStatus.CANCELLED)
        self.assertFalse(stored.capacity_released)
        self.assertEqual(stored.release_reason, "AFTER_EVENT_START")
        self.assertTrue(
            AuditLog.objects.filter(
                action_code="registration.cancelled", target_id=str(stored.pk)
            ).exists()
        )
        double_after = self.api_post(third_client, f"/api/v1/registrations/{third_reg['id']}/cancel/", {})
        self.assertEqual(double_after.status_code, 409)
        after_allocation.refresh_from_db()
        self.assertEqual(after_allocation.competitor_reserved, 1)

    def test_authentication_and_authorization_for_participant_endpoints(self):
        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/v1/me/registrations/").status_code, 401)
        self.assertEqual(
            self.api_post(anonymous, "/api/v1/registrations/", {"event": self.event.slug}).status_code, 401
        )

        auditor = self.make_admin(email="auditor@example.ac.tz", role=RoleName.AUDITOR)
        auditor_client = self.admin_client(auditor)
        self.assertEqual(auditor_client.get("/api/v1/admin/registrations/").status_code, 403)
        self.assertEqual(auditor_client.get("/api/v1/admin/universities/").status_code, 403)
        self.assertEqual(
            self.api_post(auditor_client, "/api/v1/admin/events/", self.event_payload(slug="auditor-event")).status_code,
            403,
        )
