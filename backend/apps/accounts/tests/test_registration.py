import json

from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.accounts.tests.utils import ApiTestMixin
from apps.audit.models import AuditLog
from apps.registrations.models import Registration
from apps.universities.models import University, UniversityAllocation


@override_settings(DJANGO_SECURE_COOKIES=False)
class RegistrationTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_open_event(university=self.university)

    def test_valid_registration_creates_pending_account_reserves_place_and_logs_in(self):
        response = self.register(
            self.client,
            university=self.university.pk,
            first_name="  Amina  ",
            last_name="  Juma  ",
            email="Amina@Example.ac.tz",
            username="  Shadow  ",
        )
        self.assertEqual(response.status_code, 201, response.content)
        data = response.json()
        self.assertEqual(data["email"], "amina@example.ac.tz")
        self.assertEqual(data["username"], "shadow")
        self.assertEqual(data["first_name"], "Amina")
        self.assertEqual(data["last_name"], "Juma")
        self.assertEqual(data["phone_number"], "+255700000000")
        self.assertEqual(data["account_category"], "COMPETITOR")
        self.assertEqual(data["account_status"], "ACTIVE")
        self.assertEqual(data["application"]["status"], "UNDER_REVIEW")
        self.assertEqual(data["application"]["audience"], "COMPETITOR")
        self.assertEqual(data["application"]["event"]["slug"], "kiut-cyber-competition")
        self.assertEqual(data["session"]["user"]["email"], "amina@example.ac.tz")

        user = User.objects.get(email="amina@example.ac.tz")
        self.assertEqual(user.full_name, "Amina Juma")
        self.assertEqual(user.first_name, "Amina")
        self.assertEqual(user.last_name, "Juma")
        self.assertEqual(user.phone_number, "+255700000000")
        self.assertEqual(user.gender, User.Gender.RATHER_NOT_SAY)
        self.assertEqual(user.username, "shadow")
        self.assertEqual(user.university_id, self.university.pk)
        self.assertEqual(user.registration_number, "")
        self.assertTrue(user.consent_accepted)
        self.assertEqual(user.account_status, User.AccountStatus.ACTIVE)
        self.assertTrue(user.password.startswith("argon2"))
        self.assertTrue(user.avatar_variant)
        self.assertEqual(data["session"]["user"]["avatar_variant"]["id"], user.avatar_variant)

        registration = Registration.objects.get(user=user)
        self.assertEqual(registration.status, "UNDER_REVIEW")
        self.assertIsNone(user.email_verified_at)
        self.assertEqual(registration.event_id, self.event.pk)
        self.assertEqual(registration.college_id_document.name, "")
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.university)
        self.assertEqual(allocation.competitor_reserved, 1)

        # Registration authenticates the new account directly.
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        dashboard = self.client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        self.assertEqual(dashboard.json()["username"], "shadow")
        self.assertFalse(dashboard.json()["approved"])

    @override_settings(DEVELOPMENT_MODE=True)
    def test_development_mode_auto_approves_for_local_testing_only(self):
        response = self.register(self.client)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["application"]["status"], "APPROVED")
        self.assertIn("development testing", response.json()["message"])
        user = User.objects.get(email="amina@example.ac.tz")
        self.assertIsNotNone(user.email_verified_at)
        self.assertTrue(self.client.get("/api/v1/dashboard/").json()["approved"])

    def test_attendee_registration_reserves_guest_slot_without_document(self):
        response = self.register(
            self.client,
            audience="GUEST",
            email="guest@example.ac.tz",
            username="guestuser",
            first_name="Baraka",
            last_name="Mwita",
        )
        self.assertEqual(response.status_code, 201, response.content)
        user = User.objects.get(email="guest@example.ac.tz")
        self.assertEqual(user.account_category, "GUEST")
        self.assertEqual(user.registration_number, "")
        allocation = UniversityAllocation.objects.get(event=self.event, university=self.university)
        self.assertEqual(allocation.guest_reserved, 1)

    def test_other_institution_is_stored_exactly_and_identifiable(self):
        response = self.register(
            self.client,
            university=None,
            other_university="  Mzumbe   University  ",
            username="mzumbeuser",
            email="mzumbe@example.ac.tz",
        )
        self.assertEqual(response.status_code, 201, response.content)
        user = User.objects.get(email="mzumbe@example.ac.tz")
        self.assertEqual(user.university.name, "Mzumbe University")
        self.assertTrue(user.university.is_unlisted)
        self.assertEqual(user.university.type, University.Type.OTHER)
        self.assertEqual(user.university.short_name[:6], "OTHER-")
        registration = Registration.objects.get(user=user)
        self.assertEqual(registration.university_id, user.university_id)
        allocation = UniversityAllocation.objects.get(event=self.event, university=user.university)
        self.assertEqual(allocation.competitor_reserved, 1)
        self.assertTrue(allocation.competitor_limit is not None)

        admin = self.make_admin(email="admin-other@example.ac.tz", role=RoleName.REGISTRATION_VERIFIER)
        admin_client = APIClient()
        self.login_admin(admin_client, admin)
        detail = admin_client.get(f"/api/v1/admin/registrations/{registration.pk}/")
        self.assertEqual(detail.status_code, 200, detail.content)
        body = detail.json()
        self.assertEqual(body["university"]["name"], "Mzumbe University")
        self.assertTrue(body["university"]["is_unlisted"])
        self.assertEqual(body["applicant"]["phone_number"], "+255700000000")
        self.assertEqual(body["applicant"]["first_name"], "Amina")

    def test_invalid_registration_rejected_with_field_errors(self):
        response = self.register(self.client, consent=False)
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("consent", response.json()["error"]["details"]["fields"])

        response = self.register(self.client, password_confirm="Different-Password-123")
        self.assertEqual(response.status_code, 400)
        self.assertIn("password_confirm", response.json()["error"]["details"]["fields"])

        response = self.register(self.client, university=None, other_university="   ")
        self.assertEqual(response.status_code, 400)
        self.assertIn("university", response.json()["error"]["details"]["fields"])

        response = self.register(self.client, other_university="Mzumbe University")
        self.assertEqual(response.status_code, 400)
        self.assertIn("university", response.json()["error"]["details"]["fields"])

        response = self.register(self.client, other_university="x" * 151)
        self.assertEqual(response.status_code, 400)
        self.assertIn("other_university", response.json()["error"]["details"]["fields"])

        response = self.register(self.client, phone_number="abc")
        self.assertEqual(response.status_code, 400)
        self.assertIn("phone_number", response.json()["error"]["details"]["fields"])

        response = self.register(self.client, gender="UNKNOWN")
        self.assertEqual(response.status_code, 400)
        self.assertIn("gender", response.json()["error"]["details"]["fields"])

        # Removed event selection and old fields are rejected.
        response = self.register(self.client, event="kiut-cyber-competition")
        self.assertEqual(response.status_code, 400, response.content)
        response = self.register(self.client, registration_number="KIUT/1")
        self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(User.objects.count(), 0)

    def test_common_passwords_are_rejected_and_minimal_password_policy_applies(self):
        # Common passwords are blocked by the common-password validator.
        common_passwords = ("password", "12345678", "qwerty123", "abcdefgh")
        for index, password in enumerate(common_passwords):
            response = self.register(
                APIClient(),
                email=f"common{index}@example.ac.tz",
                username=f"common{index}",
                password=password,
                password_confirm=password,
            )
            self.assertEqual(response.status_code, 400, (password, response.content))
            messages = " ".join(response.json()["error"]["details"]["fields"]["password"]).lower()
            self.assertIn("too common", messages)

        # Non-common passwords without composition rules are still accepted.
        passwords = (
            "lowercaseonlylongpassphrase",  # lowercase only
            "this is a long passphrase with spaces and no uppercase or numbers",
            "Strong-Pass-2026!",
        )
        for index, password in enumerate(passwords):
            email = f"accepted{index}@example.ac.tz"
            username = f"accepted{index}"
            client = APIClient()
            response = self.register(
                client,
                email=email,
                username=username,
                password=password,
                password_confirm=password,
            )
            self.assertEqual(response.status_code, 201, (password, response.content))
            user = User.objects.get(email=email)
            self.assertTrue(user.password.startswith("argon2"))
            self.assertTrue(user.check_password(password))
            self.assertEqual(client.get("/api/v1/auth/session/").status_code, 200)
            dashboard = client.get("/api/v1/dashboard/")
            self.assertEqual(dashboard.status_code, 200, dashboard.content)
            self.assertEqual(dashboard.json()["username"], username)

        response = self.register(
            self.client,
            email="short@example.ac.tz",
            username="shortuser",
            password="short",
            password_confirm="short",
        )
        self.assertEqual(response.status_code, 400, response.content)
        messages = " ".join(response.json()["error"]["details"]["fields"]["password"]).lower()
        self.assertIn("at least 15", messages)

    def test_duplicate_email_is_rejected(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        response = self.register(
            self.client,
            username="seconduser",
            email="amina@example.ac.tz",
        )
        self.assertEqual(response.status_code, 409, response.content)
        self.assertEqual(response.json()["error"]["code"], "EMAIL_ACCOUNT_EXISTS")
        self.assertEqual(User.objects.count(), 1)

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
