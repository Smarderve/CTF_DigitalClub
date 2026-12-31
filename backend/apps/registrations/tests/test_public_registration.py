import threading
from datetime import timedelta

from django.db import connections
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.registrations import registration_flow, services
from apps.registrations.models import Registration
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.universities.models import University, UniversityAllocation
from common.exceptions import ApiError


def public_payload(**overrides):
    data = {
        "audience": "COMPETITOR",
        "first_name": "Amina",
        "last_name": "Juma",
        "username": "shadow",
        "email": "shadow@example.ac.tz",
        "phone_number": "+255 700 000 000",
        "password": "Long-Test-Password-2026",
        "password_confirm": "Long-Test-Password-2026",
        "consent": True,
    }
    data.update(overrides)
    return data


class PublicRegistrationTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(slug="kiut-cyber-competition")
        self.allocate(self.event, self.kiut, competitor_limit=1, guest_limit=1)

    def register_public(self, client=None, **overrides):
        client = client or self.client
        payload = public_payload(**overrides)
        if "university" not in overrides and "other_university" not in overrides:
            payload["university"] = self.kiut.pk
        token = self.csrf_token(client)
        return client.post(
            "/api/v1/auth/register/",
            payload,
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )

    def approve(self, registration, *, admin=None):
        admin = admin or self.make_admin(
            email="approver@example.ac.tz", role=RoleName.REGISTRATION_APPROVER
        )
        admin_client = self.admin_client(admin)
        verified = self.api_post(
            admin_client,
            f"/api/v1/admin/registrations/{registration.pk}/verification/",
            {"verification_type": "DOCUMENT", "outcome": "PASSED", "notes": "Checked"},
        )
        self.assertEqual(verified.status_code, 201, verified.content)
        decision = self.api_post(
            admin_client,
            f"/api/v1/admin/registrations/{registration.pk}/decision/",
            {"decision": "APPROVED", "reason": "Verified"},
        )
        self.assertEqual(decision.status_code, 200, decision.content)
        return admin_client

    def test_configured_options_show_remaining_positions_and_full_states(self):
        options = self.client.get("/api/v1/registration-options/")
        self.assertEqual(options.status_code, 200, options.content)
        body = options.json()
        self.assertEqual(body["event"]["slug"], "kiut-cyber-competition")
        self.assertTrue(body["event"]["registration_open"])
        college = body["universities"][0]
        self.assertEqual(college["university"]["short_name"], "KIUT")
        self.assertEqual(college["challenger"]["remaining"], 1)
        self.assertTrue(college["challenger"]["available"])
        self.assertEqual(college["guest"]["remaining"], 1)
        self.assertTrue(college["guest"]["available"])

        first = self.register_public()
        self.assertEqual(first.status_code, 201, first.content)
        options = self.client.get("/api/v1/registration-options/").json()
        college = options["universities"][0]
        self.assertEqual(college["challenger"]["remaining"], 0)
        self.assertEqual(college["challenger"]["status"], "FULLY_BOOKED")
        self.assertFalse(college["challenger"]["available"])
        self.assertTrue(college["guest"]["available"])

        second = self.register_public(
            username="secondchallenger",
            email="second@example.ac.tz",
            first_name="Second",
            last_name="Challenger",
        )
        self.assertEqual(second.status_code, 409, second.content)
        self.assertEqual(second.json()["error"]["code"], "COMPETITOR_CAPACITY_FULL")
        self.assertEqual(User.objects.filter(username="secondchallenger").exists(), False)

        guest = self.register_public(
            audience="GUEST",
            username="spectator",
            email="spectator@example.ac.tz",
            first_name="Guest",
            last_name="Student",
        )
        self.assertEqual(guest.status_code, 201, guest.content)

        self.event.leadership_contact_email = "leadership@kiut.ac.tz"
        self.event.leadership_contact_name = "KIUT Digital Club Leadership"
        self.event.save(update_fields=["leadership_contact_email", "leadership_contact_name"])

        options = self.client.get("/api/v1/registration-options/").json()
        college = options["universities"][0]
        self.assertTrue(college["both_full"])
        self.assertEqual(options["contact"]["email"], "leadership@kiut.ac.tz")

        full = self.register_public(username="thirduser", email="third@example.ac.tz")
        self.assertEqual(full.status_code, 409, full.content)
        body = full.json()
        self.assertEqual(body["error"]["code"], "ALL_CAPACITY_FULL")
        self.assertIn("No Positions Available", body["error"]["message"])
        self.assertEqual(body["error"]["details"]["contact"]["email"], "leadership@kiut.ac.tz")
        self.assertEqual(Registration.objects.count(), 2)

        # An unlisted institution is not blocked by KIUT's allocation.
        other = self.register_public(
            university=None,
            other_university="Mzumbe University",
            username="otheruser",
            email="other@example.ac.tz",
        )
        self.assertEqual(other.status_code, 201, other.content)
        user = User.objects.get(email="other@example.ac.tz")
        self.assertTrue(user.university.is_unlisted)
        self.assertEqual(user.university.name, "Mzumbe University")

    def test_unlisted_institution_is_visible_in_admin_listing(self):
        created = self.register_public(
            university=None,
            other_university="Ardhi University",
            username="ardhi",
            email="ardhi@example.ac.tz",
        )
        self.assertEqual(created.status_code, 201, created.content)
        admin = self.make_admin(email="listing@example.ac.tz", role=RoleName.REGISTRATION_VERIFIER)
        admin_client = self.admin_client(admin)
        listing = admin_client.get("/api/v1/admin/registrations/")
        self.assertEqual(listing.status_code, 200, listing.content)
        item = listing.json()["results"][0]
        self.assertEqual(item["university"]["name"], "Ardhi University")
        self.assertTrue(item["university"]["is_unlisted"])
        self.assertEqual(item["applicant"]["phone_number"], "+255700000000")

        options = self.client.get("/api/v1/registration-options/").json()
        names = [item["university"]["name"] for item in options["universities"]]
        self.assertNotIn("Ardhi University", names)

    def test_invalid_university_and_removed_fields_are_rejected(self):
        inactive = University.objects.create(name="Inactive College", short_name="INACT", active=False)
        bad_college = self.register_public(university=inactive.pk)
        self.assertEqual(bad_college.status_code, 400)
        self.assertIn("university", bad_college.json()["error"]["details"]["fields"])

        removed_event = self.register_public(event="kiut-cyber-competition")
        self.assertEqual(removed_event.status_code, 400)
        self.assertIn("non_field_errors", removed_event.json()["error"]["details"]["fields"])

        removed_id = self.register_public(registration_number="KIUT/1")
        self.assertEqual(removed_id.status_code, 400)
        self.assertIn("non_field_errors", removed_id.json()["error"]["details"]["fields"])

        removed_upload = self.register_public(college_id_image="not-a-file")
        self.assertEqual(removed_upload.status_code, 400)
        self.assertIn("non_field_errors", removed_upload.json()["error"]["details"]["fields"])
        self.assertEqual(User.objects.count(), 0)

    def test_cancellation_and_expiry_release_reserved_position(self):
        first = self.register_public()
        self.assertEqual(first.status_code, 201, first.content)
        registration = Registration.objects.get()
        self.assertAlmostEqual(
            (registration.review_deadline_at - registration.reservation_created_at).total_seconds(),
            72 * 3600,
            delta=5,
        )
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.kiut)
        self.assertEqual(allocation.competitor_reserved, 1)

        participant = APIClient()
        self.assertEqual(self.login(participant, "shadow", "Long-Test-Password-2026").status_code, 200)
        cancelled = self.api_post(participant, f"/api/v1/registrations/{registration.pk}/cancel/", {})
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        self.assertEqual(cancelled.json()["status"], "CANCELLED")
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, 0)
        self.event.refresh_from_db()
        self.assertEqual(self.event.competitor_reserved, 0)

        replacement = self.register_public(
            username="replacement",
            email="replacement@example.ac.tz",
        )
        self.assertEqual(replacement.status_code, 201, replacement.content)
        second = Registration.objects.exclude(pk=registration.pk).get()
        Registration.objects.filter(pk=second.pk).update(status="UNDER_REVIEW", review_deadline_at=timezone.now() - timedelta(minutes=1))
        expired = services.expire_registration(second.pk)
        self.assertEqual(expired.status, "EXPIRED")
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, 0)

    def test_pending_competitor_is_authenticated_with_immediate_challenge_access(self):
        created = self.register_public()
        self.assertEqual(created.status_code, 201, created.content)
        self.assertIn("session", created.json())
        self.assertEqual(created.json()["session"]["user"]["username"], "shadow")
        self.assertEqual(created.json()["application"]["status"], "UNDER_REVIEW")
        self.assertIn("review", created.json()["message"].lower())
        registration = Registration.objects.get()
        self.assertIsNone(registration.user.email_verified_at)
        self.assertEqual(registration.status, "UNDER_REVIEW")

        client = APIClient()
        login_response = self.login(client, "shadow", "Long-Test-Password-2026")
        self.assertEqual(login_response.status_code, 200, login_response.content)
        self.assertEqual(login_response.json()["session"]["user"]["account_status"], "ACTIVE")
        self.assertEqual(client.get("/api/v1/auth/session/").status_code, 200)
        dashboard = client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        body = dashboard.json()
        self.assertFalse(body["approved"])
        self.assertTrue(body["challenge_access"])
        self.assertEqual(body["event"]["slug"], "kiut-cyber-competition")
        self.assertTrue(body["challenges"]["available"])
        pending_challenges = client.get("/api/v1/competition/challenges/")
        self.assertEqual(pending_challenges.status_code, 200, pending_challenges.content)
        self.assertTrue(pending_challenges.json()["available"])

        self.approve(registration)
        registration.refresh_from_db()
        registration.user.refresh_from_db()
        self.assertEqual(registration.status, "APPROVED")
        self.assertEqual(registration.user.account_status, User.AccountStatus.ACTIVE)
        self.event.state = self.event.State.ACTIVE
        self.event.save(update_fields=["state"])

        dashboard = client.get("/api/v1/dashboard/").json()
        self.assertTrue(dashboard["approved"])
        self.assertTrue(dashboard["challenge_access"])
        self.assertFalse(dashboard["onboarding"]["completed"])
        challenges = client.get("/api/v1/competition/challenges/")
        self.assertEqual(challenges.status_code, 200, challenges.content)
        self.assertTrue(challenges.json()["available"])

    @override_settings(DEVELOPMENT_MODE=True)
    def test_development_mode_keeps_immediate_local_access(self):
        created = self.register_public()
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(created.json()["application"]["status"], "APPROVED")
        registration = Registration.objects.get()
        self.assertEqual(registration.status, "APPROVED")
        self.assertIsNotNone(registration.user.email_verified_at)
        self.assertTrue(self.client.get("/api/v1/dashboard/").json()["approved"])
        self.assertEqual(self.client.get("/api/v1/competition/challenges/").status_code, 200)


class ConcurrentPublicRegistrationTests(Phase2TestMixin, TransactionTestCase):
    @override_settings(CONFIGURED_COMPETITION_SLUG="race-event")
    def test_two_public_registrations_cannot_take_the_last_position(self):
        kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        event = self.make_event(slug="race-event")
        allocation = UniversityAllocation.objects.get(event=event, university=kiut)
        allocation.competitor_limit = 1
        allocation.guest_limit = 0
        allocation.save(update_fields=["competitor_limit", "guest_limit"])

        barrier = threading.Barrier(2)
        outcomes: list[str] = []
        lock = threading.Lock()

        def attempt(index: int):
            try:
                barrier.wait(timeout=10)
                registration_flow.register_account_and_application(
                    first_name="Racer",
                    last_name=str(index),
                    username=f"racer{index}",
                    email=f"racer{index}@example.ac.tz",
                    phone_number="+255 700 000 000",
                    password="Long-Test-Password-2026",
                    university=kiut,
                    audience="COMPETITOR",
                    consent=True,
                )
                result = "SUCCESS"
            except ApiError as exc:
                result = exc.code
            except Exception as exc:  # pragma: no cover
                result = f"ERROR:{type(exc).__name__}:{exc}"
            finally:
                connections.close_all()
            with lock:
                outcomes.append(result)

        threads = [threading.Thread(target=attempt, args=(index,)) for index in (1, 2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
            self.assertFalse(thread.is_alive())

        self.assertEqual(outcomes.count("SUCCESS"), 1, outcomes)
        failure = [item for item in outcomes if item != "SUCCESS"][0]
        self.assertIn(failure, ("COMPETITOR_CAPACITY_FULL", "ALL_CAPACITY_FULL"), outcomes)
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, 1)
        self.assertEqual(Registration.objects.count(), 1)
        self.assertEqual(User.objects.filter(username__in=["racer1", "racer2"]).count(), 1)
