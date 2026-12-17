import json

from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.tests.utils import ApiTestMixin, sample_png
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.registrations.models import Registration
from apps.universities.models import University, UniversityAllocation


@override_settings(DJANGO_SECURE_COOKIES=False)
class RegistrationTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university()
        self.event = self.make_open_event(university=self.university)

    def test_valid_registration_creates_pending_account_and_reserved_application(self):
        response = self.register(
            self.client,
            university=self.university.pk,
            event=self.event,
            email="Amina@Example.ac.tz",
            username="  Shadow  ",
            full_name="  Amina   Juma  ",
        )
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertEqual(data["email"], "amina@example.ac.tz")
        self.assertEqual(data["username"], "shadow")
        self.assertEqual(data["account_category"], "COMPETITOR")
        self.assertEqual(data["account_status"], "PENDING_VERIFICATION")
        self.assertEqual(data["application"]["status"], "UNDER_REVIEW")
        self.assertEqual(data["application"]["audience"], "COMPETITOR")

        user = User.objects.get(email="amina@example.ac.tz")
        self.assertEqual(user.full_name, "Amina Juma")
        self.assertEqual(user.username, "shadow")
        self.assertEqual(user.university_id, self.university.pk)
        self.assertEqual(user.registration_number, "KIUT/BCS/2024/0123")
        self.assertEqual(user.registration_number_normalized, "KIUT/BCS/2024/0123")
        self.assertTrue(user.consent_accepted)
        self.assertEqual(user.account_status, User.AccountStatus.PENDING_VERIFICATION)
        self.assertTrue(user.password.startswith("argon2"))

        registration = Registration.objects.get(user=user)
        self.assertEqual(registration.status, "UNDER_REVIEW")
        self.assertTrue(registration.college_id_document.name.startswith("private/college_ids/"))
        self.assertEqual(registration.college_id_content_type, "image/png")
        self.assertEqual(registration.college_id_original_name, "college-id.png")
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.university)
        self.assertEqual(allocation.competitor_reserved, 1)

    def test_guest_registration_requires_college_id_and_reserves_guest_slot(self):
        response = self.register(
            self.client,
            audience="GUEST",
            email="guest@example.ac.tz",
            username="guestuser",
            full_name="Baraka Mwita",
            registration_number="GUEST/001",
        )
        self.assertEqual(response.status_code, 201, response.content)
        user = User.objects.get(email="guest@example.ac.tz")
        self.assertEqual(user.account_category, "GUEST")
        self.assertEqual(user.registration_number, "GUEST/001")
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.university)
        self.assertEqual(allocation.guest_reserved, 1)

    def test_invalid_registration_rejected_with_field_errors(self):
        # Missing consent
        response = self.register(self.client, consent=False)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("consent", response.json()["error"]["details"]["fields"])

        # Password mismatch
        response = self.register(self.client, password_confirm="Different-Password-123")
        self.assertEqual(response.status_code, 400)
        self.assertIn("password_confirm", response.json()["error"]["details"]["fields"])

        # Missing registration number
        response = self.register(self.client, registration_number="")
        self.assertEqual(response.status_code, 400)
        self.assertIn("registration_number", response.json()["error"]["details"]["fields"])

        # Missing college ID
        response = self.register(self.client, college_id_image="")
        self.assertEqual(response.status_code, 400)
        self.assertIn("college_id_image", response.json()["error"]["details"]["fields"])

        # Removed/unapproved fields are rejected
        response = self.register(self.client, phone="+255700000000")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(User.objects.count(), 0)

    def test_password_minimum_eight_no_composition_and_reject_common_or_numeric(self):
        # Eight lowercase characters work without composition rules.
        ok = self.register(
            self.client,
            email="simple@example.ac.tz",
            username="simpleuser",
            registration_number="SIMPLE/1",
            password="abcdfghi",
            password_confirm="abcdfghi",
        )
        self.assertEqual(ok.status_code, 201, ok.content)

        for password, expected in (
            ("short", "too short"),
            ("12345678", "entirely numeric"),
            ("password", "too common"),
        ):
            response = self.register(
                self.client,
                email=f"{password}@example.ac.tz",
                username=f"u{abs(hash(password)) % 100000}",
                registration_number=f"REG/{password}",
                password=password,
                password_confirm=password,
            )
            self.assertEqual(response.status_code, 400, response.content)
            messages = " ".join(response.json()["error"]["details"]["fields"]["password"]).lower()
            self.assertIn(expected, messages)

        long_pass = "this is a long passphrase with spaces and no uppercase or numbers"
        ok_long = self.register(
            self.client,
            email="long@example.ac.tz",
            username="longpassuser",
            registration_number="LONG/1",
            password=long_pass,
            password_confirm=long_pass,
        )
        self.assertEqual(ok_long.status_code, 201, ok_long.content)

    def test_duplicate_email_is_rejected(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        response = self.register(
            self.client,
            username="seconduser",
            registration_number="OTHER/2024/9",
        )
        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["error"]["code"], "EMAIL_ACCOUNT_EXISTS")
        self.assertEqual(User.objects.count(), 1)

    def test_duplicate_registration_number_at_same_university_is_rejected(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        response = self.register(
            self.client,
            email="second@example.ac.tz",
            username="seconduser",
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("registration_number", response.json()["error"]["details"]["fields"])

    def test_inactive_university_is_rejected(self):
        inactive = University.objects.create(name="Old University", short_name="OLD", active=False)
        response = self.register(self.client, university=inactive.pk)
        self.assertEqual(response.status_code, 400)
        self.assertIn("university", response.json()["error"]["details"]["fields"])

    def test_password_hash_is_not_stored_or_audited(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        entry = AuditLog.objects.get(action_code="registration.application_submitted")
        serialised = json.dumps({"before": entry.before_state, "after": entry.after_state, "reason": entry.reason})
        self.assertNotIn("Correct-Horse-Battery-9", serialised)
        self.assertNotIn("argon2", serialised)
        self.assertNotIn("college-id.png", serialised)
