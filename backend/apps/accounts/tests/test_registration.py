import json

from django.conf import settings
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.tests.utils import ApiTestMixin
from apps.audit.models import AuditLog
from apps.universities.models import University


@override_settings(DJANGO_SECURE_COOKIES=False)
class RegistrationTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university()

    def test_competitor_registration_succeeds_with_approved_fields(self):
        response = self.register(
            self.client,
            university=self.university.pk,
            email="Amina@Example.ac.tz",
            full_name="  Amina   Juma  ",
        )
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertEqual(data["email"], "amina@example.ac.tz")
        self.assertEqual(data["account_category"], "COMPETITOR")
        self.assertEqual(data["account_status"], "ACTIVE")

        user = User.objects.get(email="amina@example.ac.tz")
        self.assertEqual(user.full_name, "Amina Juma")
        self.assertEqual(user.university_id, self.university.pk)
        self.assertEqual(user.registration_number, "KIUT/BCS/2024/0123")
        self.assertEqual(user.registration_number_normalized, "KIUT/BCS/2024/0123")
        self.assertTrue(user.consent_accepted)
        self.assertIsNotNone(user.consent_accepted_at)
        self.assertEqual(user.consent_version, settings.CONSENT_VERSION)
        self.assertTrue(user.password.startswith("argon2"))
        self.assertNotEqual(user.password, "Correct-Horse-Battery-9")

    def test_guest_registration_succeeds_without_registration_number(self):
        response = self.register(
            self.client,
            audience="GUEST",
            email="guest@example.ac.tz",
            full_name="Baraka Mwita",
            registration_number="",
        )
        self.assertEqual(response.status_code, 201, response.content)
        user = User.objects.get(email="guest@example.ac.tz")
        self.assertEqual(user.account_category, "GUEST")
        self.assertEqual(user.registration_number, "")
        self.assertTrue(user.consent_accepted)

    def test_invalid_registration_rejected(self):
        # Missing consent
        response = self.register(self.client, consent=False)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertIn("consent", response.json()["error"]["details"]["fields"])

        # Password mismatch
        response = self.register(self.client, password_confirm="Different-Password-123")
        self.assertEqual(response.status_code, 400)
        self.assertIn("password_confirm", response.json()["error"]["details"]["fields"])

        # Competitor without registration number
        response = self.register(self.client, registration_number="")
        self.assertEqual(response.status_code, 400)
        self.assertIn("registration_number", response.json()["error"]["details"]["fields"])

        # Weak password
        response = self.register(self.client, password="short", password_confirm="short")
        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json()["error"]["details"]["fields"])

        # Removed / unapproved fields are rejected, not silently accepted
        response = self.register(self.client, phone="+255700000000")
        self.assertEqual(response.status_code, 400)
        response = self.register(self.client, audience="GUEST", registration_number="SHOULD-NOT-BE-HERE")
        self.assertEqual(response.status_code, 400)
        response = self.register(self.client, college_or_department="Computing")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(User.objects.count(), 0)

    def test_duplicate_email_is_rejected(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        response = self.register(self.client, registration_number="OTHER/2024/9")
        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["error"]["code"], "EMAIL_ACCOUNT_EXISTS")
        self.assertEqual(User.objects.count(), 1)

    def test_duplicate_registration_number_at_same_university_is_rejected(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        response = self.register(self.client, email="second@example.ac.tz")
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("registration_number", response.json()["error"]["details"]["fields"])

    def test_inactive_university_is_rejected(self):
        inactive = University.objects.create(name="Old University", short_name="OLD", active=False)
        response = self.register(self.client, university=inactive.pk)
        self.assertEqual(response.status_code, 400)
        self.assertIn("university", response.json()["error"]["details"]["fields"])

    def test_password_hash_is_not_stored_or_audited(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        entry = AuditLog.objects.get(action_code="auth.register")
        serialised = json.dumps({"before": entry.before_state, "after": entry.after_state, "reason": entry.reason})
        self.assertNotIn("Correct-Horse-Battery-9", serialised)
        self.assertNotIn("argon2", serialised)
