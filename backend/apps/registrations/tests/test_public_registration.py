import threading
from datetime import timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connections
from django.test import TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.accounts.tests.utils import sample_png
from apps.registrations import registration_flow, services
from apps.registrations.models import Registration
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.universities.models import University, UniversityAllocation
from common.exceptions import ApiError


def public_payload(**overrides):
    data = {
        "event": "college-ctf",
        "audience": "COMPETITOR",
        "full_name": "Amina Juma",
        "username": "shadow",
        "email": "shadow@example.ac.tz",
        "password": "abcdfghi",
        "password_confirm": "abcdfghi",
        "registration_number": "KIUT/BCS/2024/0123",
        "consent": True,
    }
    data.update(overrides)
    return data


class PublicRegistrationTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(slug="college-ctf")
        self.allocate(self.event, self.kiut, competitor_limit=1, guest_limit=1)

    def register_public(self, client=None, **overrides):
        client = client or self.client
        payload = public_payload(**overrides)
        if "university" not in overrides:
            payload["university"] = self.kiut.pk
        if "college_id_image" not in payload:
            payload["college_id_image"] = sample_png()
        token = self.csrf_token(client)
        return client.post(
            "/api/v1/auth/register/",
            payload,
            format="multipart",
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

    def test_college_options_show_remaining_positions_and_full_states(self):
        options = self.client.get(f"/api/v1/events/{self.event.slug}/registration-options/")
        self.assertEqual(options.status_code, 200, options.content)
        college = options.json()["universities"][0]
        self.assertEqual(college["university"]["short_name"], "KIUT")
        self.assertEqual(college["challenger"]["remaining"], 1)
        self.assertTrue(college["challenger"]["available"])
        self.assertEqual(college["guest"]["remaining"], 1)
        self.assertTrue(college["guest"]["available"])

        first = self.register_public()
        self.assertEqual(first.status_code, 201, first.content)
        options = self.client.get(f"/api/v1/events/{self.event.slug}/registration-options/").json()
        college = options["universities"][0]
        self.assertEqual(college["challenger"]["remaining"], 0)
        self.assertEqual(college["challenger"]["status"], "FULLY_BOOKED")
        self.assertFalse(college["challenger"]["available"])
        self.assertTrue(college["guest"]["available"])

        second = self.register_public(
            username="secondchallenger",
            email="second@example.ac.tz",
            registration_number="KIUT/BCS/2024/0999",
            full_name="Second Challenger",
        )
        self.assertEqual(second.status_code, 409, second.content)
        self.assertEqual(second.json()["error"]["code"], "COMPETITOR_CAPACITY_FULL")
        self.assertEqual(User.objects.filter(username="secondchallenger").exists(), False)

        # Guest remains selectable when Challenger is full.
        guest = self.register_public(
            audience="GUEST",
            username="spectator",
            email="spectator@example.ac.tz",
            registration_number="KIUT/BCS/2024/0555",
            full_name="Guest Student",
        )
        self.assertEqual(guest.status_code, 201, guest.content)

        self.event.leadership_contact_email = "leadership@kiut.ac.tz"
        self.event.leadership_contact_name = "KIUT Digital Club Leadership"
        self.event.save(update_fields=["leadership_contact_email", "leadership_contact_name"])

        options = self.client.get(f"/api/v1/events/{self.event.slug}/registration-options/").json()
        college = options["universities"][0]
        self.assertTrue(college["both_full"])
        self.assertEqual(options["contact"]["email"], "leadership@kiut.ac.tz")

        full = self.register_public(
            username="thirduser",
            email="third@example.ac.tz",
            registration_number="KIUT/BCS/2024/0444",
        )
        self.assertEqual(full.status_code, 409, full.content)
        body = full.json()
        self.assertEqual(body["error"]["code"], "ALL_CAPACITY_FULL")
        self.assertIn("No Positions Available", body["error"]["message"])
        self.assertEqual(body["error"]["details"]["contact"]["email"], "leadership@kiut.ac.tz")
        self.assertEqual(Registration.objects.count(), 2)

    def test_invalid_college_and_invalid_upload_are_rejected(self):
        inactive = University.objects.create(name="Inactive College", short_name="INACT", active=False)
        bad_college = self.register_public(university=inactive.pk)
        self.assertEqual(bad_college.status_code, 400)
        self.assertIn("university", bad_college.json()["error"]["details"]["fields"])

        bad_type = self.register_public(
            username="badfile",
            email="badfile@example.ac.tz",
            registration_number="BAD/1",
            college_id_image=SimpleUploadedFile("id.txt", b"not an image", content_type="text/plain"),
        )
        self.assertEqual(bad_type.status_code, 400)
        self.assertIn("college_id_image", bad_type.json()["error"]["details"]["fields"])

        fake_png = self.register_public(
            username="fakepng",
            email="fakepng@example.ac.tz",
            registration_number="BAD/2",
            college_id_image=SimpleUploadedFile("id.png", b"not a real png", content_type="image/png"),
        )
        self.assertEqual(fake_png.status_code, 400)
        self.assertIn("college_id_image", fake_png.json()["error"]["details"]["fields"])

        oversized = self.register_public(
            username="bigfile",
            email="bigfile@example.ac.tz",
            registration_number="BAD/3",
            college_id_image=SimpleUploadedFile(
                "big.png", b"\x89PNG\r\n\x1a\n" + b"0" * (5 * 1024 * 1024 + 5), content_type="image/png"
            ),
        )
        self.assertEqual(oversized.status_code, 400)
        self.assertIn("college_id_image", oversized.json()["error"]["details"]["fields"])
        self.assertEqual(User.objects.count(), 0)

    def test_college_id_document_is_private_and_reviewer_only(self):
        created = self.register_public()
        self.assertEqual(created.status_code, 201, created.content)
        registration = Registration.objects.get()
        self.assertTrue(registration.college_id_document.name.startswith("private/college_ids/"))
        self.assertNotIn("college_id_document", created.json()["application"])

        # Pending participant cannot download the document.
        participant = APIClient()
        self.assertEqual(self.login(participant, "shadow", "abcdfghi").status_code, 200)
        self.assertEqual(
            participant.get(f"/api/v1/admin/registrations/{registration.pk}/document/").status_code, 403
        )

        # Anonymous cannot download it.
        self.assertEqual(
            APIClient().get(f"/api/v1/admin/registrations/{registration.pk}/document/").status_code, 401
        )

        admin = self.make_admin(email="reviewer@example.ac.tz", role=RoleName.REGISTRATION_VERIFIER)
        admin_client = self.admin_client(admin)
        detail = admin_client.get(f"/api/v1/admin/registrations/{registration.pk}/")
        self.assertEqual(detail.status_code, 200)
        document = detail.json()["college_id_document"]
        self.assertEqual(document["original_name"], "college-id.png")
        self.assertEqual(document["content_type"], "image/png")
        download = admin_client.get(document["download_url"])
        self.assertEqual(download.status_code, 200)
        self.assertEqual(download["Content-Type"], "image/png")
        self.assertEqual(b"".join(download.streaming_content)[:8], b"\x89PNG\r\n\x1a\n")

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
        self.assertEqual(self.login(participant, "shadow", "abcdfghi").status_code, 200)
        cancelled = self.api_post(participant, f"/api/v1/registrations/{registration.pk}/cancel/", {})
        self.assertEqual(cancelled.status_code, 200, cancelled.content)
        self.assertEqual(cancelled.json()["status"], "CANCELLED")
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, 0)
        self.event.refresh_from_db()
        self.assertEqual(self.event.competitor_reserved, 0)

        # The freed place can be taken by another applicant.
        replacement = self.register_public(
            username="replacement",
            email="replacement@example.ac.tz",
            registration_number="KIUT/BCS/2024/0777",
        )
        self.assertEqual(replacement.status_code, 201, replacement.content)
        second = Registration.objects.exclude(pk=registration.pk).get()
        Registration.objects.filter(pk=second.pk).update(review_deadline_at=timezone.now() - timedelta(minutes=1))
        expired = services.expire_registration(second.pk)
        self.assertEqual(expired.status, "EXPIRED")
        allocation.refresh_from_db()
        self.assertEqual(allocation.competitor_reserved, 0)

    def test_pending_account_can_login_but_privileges_unlock_only_after_approval(self):
        created = self.register_public()
        self.assertEqual(created.status_code, 201, created.content)
        registration = Registration.objects.get()

        client = APIClient()
        login_response = self.login(client, "shadow", "abcdfghi")
        self.assertEqual(login_response.status_code, 200, login_response.content)
        self.assertEqual(login_response.json()["session"]["user"]["account_status"], "PENDING_VERIFICATION")
        self.assertEqual(client.get("/api/v1/auth/session/").status_code, 200)
        dashboard = client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        self.assertFalse(dashboard.json()["approved"])
        self.assertEqual(dashboard.json()["competition_status"], "UPCOMING")
        self.assertIn("under review", dashboard.json()["dashboard_message"].lower())
        self.assertFalse(dashboard.json()["challenges"]["available"])
        self.assertEqual(client.get("/api/v1/competition/challenges/").status_code, 403)
        self.assertEqual(
            self.api_post(client, "/api/v1/competition/submissions/", {"flag": "x"}).status_code, 403
        )

        self.approve(registration)
        registration.refresh_from_db()
        registration.user.refresh_from_db()
        self.assertEqual(registration.status, "APPROVED")
        self.assertEqual(registration.user.account_status, User.AccountStatus.ACTIVE)

        dashboard = client.get("/api/v1/dashboard/").json()
        self.assertTrue(dashboard["approved"])
        self.assertTrue(dashboard["onboarding"]["completed"] is False)
        challenges = client.get("/api/v1/competition/challenges/")
        self.assertEqual(challenges.status_code, 200, challenges.content)
        self.assertFalse(challenges.json()["available"])
        self.assertIn("when the competition begins", challenges.json()["message"])


class ConcurrentPublicRegistrationTests(Phase2TestMixin, TransactionTestCase):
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
                upload = sample_png(f"college-{index}.png")
                payload = public_payload(
                    event="race-event",
                    username=f"racer{index}",
                    email=f"racer{index}@example.ac.tz",
                    registration_number=f"RACE/{index}",
                )
                registration_flow.register_account_and_application(
                    event_slug=payload["event"],
                    audience="COMPETITOR",
                    full_name=payload["full_name"],
                    username=payload["username"],
                    email=payload["email"],
                    password=payload["password"],
                    university=kiut,
                    registration_number=payload["registration_number"],
                    consent=True,
                    college_id_file=upload,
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
