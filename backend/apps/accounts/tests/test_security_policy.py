import os
import subprocess
import sys
from types import SimpleNamespace

from django.conf import settings
from django.test import SimpleTestCase, override_settings
from rest_framework.test import APITestCase

from apps.accounts.roles import RoleName
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring import services as scoring_services
from common import policy


class RegistrationApprovalPolicyTests(SimpleTestCase):
    def registration(self, status):
        return SimpleNamespace(status=status)

    @override_settings(DEVELOPMENT_MODE=False)
    def test_production_accepts_only_approved_registrations(self):
        self.assertFalse(policy.registration_is_approved(None))
        self.assertFalse(policy.registration_is_approved(self.registration(RegistrationStatus.SUBMITTED)))
        self.assertFalse(policy.registration_is_approved(self.registration(RegistrationStatus.SLOT_RESERVED)))
        self.assertFalse(policy.registration_is_approved(self.registration(RegistrationStatus.UNDER_REVIEW)))
        self.assertFalse(policy.registration_is_approved(self.registration(RegistrationStatus.REJECTED)))
        self.assertFalse(policy.registration_is_approved(self.registration(RegistrationStatus.CANCELLED)))
        self.assertFalse(policy.registration_is_approved(self.registration(RegistrationStatus.EXPIRED)))
        self.assertTrue(policy.registration_is_approved(self.registration(RegistrationStatus.APPROVED)))
        self.assertEqual(policy.approved_registration_statuses(), [RegistrationStatus.APPROVED])

    @override_settings(DEVELOPMENT_MODE=True)
    def test_development_mode_allows_completed_pending_registrations(self):
        for status in (
            RegistrationStatus.SUBMITTED,
            RegistrationStatus.SLOT_RESERVED,
            RegistrationStatus.UNDER_REVIEW,
            RegistrationStatus.APPROVED,
        ):
            self.assertTrue(policy.registration_is_approved(self.registration(status)), status)
        for status in (
            RegistrationStatus.REJECTED,
            RegistrationStatus.CANCELLED,
            RegistrationStatus.EXPIRED,
        ):
            self.assertFalse(policy.registration_is_approved(self.registration(status)), status)
        statuses = policy.approved_registration_statuses()
        self.assertEqual(
            set(statuses),
            {
                RegistrationStatus.SUBMITTED,
                RegistrationStatus.SLOT_RESERVED,
                RegistrationStatus.UNDER_REVIEW,
                RegistrationStatus.APPROVED,
            },
        )


class SettingsFailClosedTests(SimpleTestCase):
    def run_settings_import(self, module, **overrides):
        env = os.environ.copy()
        for key in ("VERCEL", "RENDER", "DJANGO_SETTINGS_MODULE"):
            env.pop(key, None)
        env.update(
            {
                "KIUT_DEVELOPMENT_MODE": "false",
                "DJANGO_DEBUG": "false",
                "DJANGO_SECRET_KEY": "a-secure-production-secret-key-with-at-least-forty-characters-1234567890",
                "DB_ENGINE": "postgres",
                "DATABASE_URL": "postgres://user:password@db.example.com:5432/kiut_ctf",
                "DJANGO_ALLOWED_HOSTS": "example.com",
                "DJANGO_SECURE_COOKIES": "true",
                "DJANGO_SECURE_SSL_REDIRECT": "true",
                "DJANGO_SECURE_PROXY_SSL_HEADER": "true",
                "DJANGO_CORS_ALLOWED_ORIGINS": "https://app.example.com",
                "DJANGO_CSRF_TRUSTED_ORIGINS": "https://app.example.com",
            }
        )
        env.update(overrides)
        return subprocess.run(
            [sys.executable, "-c", f"import {module}"],
            cwd=str(settings.BASE_DIR),
            env=env,
            capture_output=True,
            text=True,
        )

    def test_valid_production_settings_load(self):
        result = self.run_settings_import("config.settings.production")
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_production_rejects_development_mode_and_debug(self):
        result = self.run_settings_import("config.settings.production", KIUT_DEVELOPMENT_MODE="true")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("KIUT_DEVELOPMENT_MODE must not be enabled in production", result.stderr)
        result = self.run_settings_import("config.settings.production", DJANGO_DEBUG="true")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("DJANGO_DEBUG must be false in production", result.stderr)

    def test_production_rejects_insecure_https_and_cookie_settings(self):
        cases = [
            ({"DJANGO_CSRF_TRUSTED_ORIGINS": "http://app.example.com"}, "must use https:// in production"),
            ({"DJANGO_CORS_ALLOWED_ORIGINS": "http://app.example.com"}, "must use https:// in production"),
            ({"DJANGO_SECURE_SSL_REDIRECT": "false"}, "DJANGO_SECURE_SSL_REDIRECT must be true in production"),
            (
                {"DJANGO_SECURE_PROXY_SSL_HEADER": "false"},
                "DJANGO_SECURE_PROXY_SSL_HEADER must be true in production",
            ),
            (
                {"DJANGO_CSRF_TRUSTED_ORIGINS": "https://*.example.com"},
                "must not contain wildcards in production",
            ),
        ]
        for overrides, expected_error in cases:
            with self.subTest(overrides=overrides):
                result = self.run_settings_import("config.settings.production", **overrides)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(expected_error, result.stderr)

    def test_production_requires_https_certificate_public_base_url(self):
        rejected = self.run_settings_import(
            "config.settings.production",
            CERTIFICATE_PUBLIC_BASE_URL="http://app.example.com",
        )
        self.assertNotEqual(rejected.returncode, 0)
        self.assertIn("CERTIFICATE_PUBLIC_BASE_URL must use https:// in production", rejected.stderr)
        fallback = self.run_settings_import(
            "config.settings.production",
            CERTIFICATE_PUBLIC_BASE_URL="http://127.0.0.1:5173",
        )
        self.assertEqual(fallback.returncode, 0, fallback.stderr)

    def test_development_settings_require_explicit_debug_and_allow_local_policy(self):
        result = self.run_settings_import("config.settings.development", DJANGO_DEBUG="true")
        self.assertEqual(result.returncode, 0, result.stderr)
        result = self.run_settings_import("config.settings.development", DJANGO_DEBUG="false")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("must not run with DJANGO_DEBUG=false", result.stderr)


class ApprovalPolicyApiTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="security-policy-event")
        self.allocate(self.event, self.kiut, competitor_limit=10, guest_limit=10)

        self.pending = self.make_participant(
            "pending@example.ac.tz", university=self.kiut, registration_number="KIUT/PENDING"
        )
        self.pending.username = "pending_player"
        self.pending.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.pending,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.UNDER_REVIEW,
            registration_number="KIUT/PENDING",
            registration_number_normalized="KIUT/PENDING",
        )

        self.approved = self.make_participant(
            "approved@example.ac.tz", university=self.kiut, registration_number="KIUT/APPROVED"
        )
        self.approved.username = "approved_player"
        self.approved.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.approved,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="KIUT/APPROVED",
            registration_number_normalized="KIUT/APPROVED",
        )

        self.guest = self.make_participant(
            "guest@example.ac.tz",
            category="GUEST",
            university=self.kiut,
            registration_number="",
        )
        self.guest.username = "guest_viewer"
        self.guest.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.guest,
            university=self.kiut,
            audience="GUEST",
            status=RegistrationStatus.APPROVED,
        )

        self.admin = self.make_admin(
            email="policy.admin@example.ac.tz",
            role=RoleName.SUPER_ADMINISTRATOR,
            mfa_enabled=True,
        )
        self.admin_client = self.admin_client(self.admin)
        self.pending_client = self.participant_client(self.pending)
        self.approved_client = self.participant_client(self.approved)
        self.guest_client = self.participant_client(self.guest)

    def test_production_policy_allows_pending_competitors_blocks_guests_and_keeps_admin_access(self):
        url = f"/api/v1/competition/challenges/?event={self.event.slug}"
        pending_allowed = self.pending_client.get(url)
        self.assertEqual(pending_allowed.status_code, 200, pending_allowed.content)
        self.assertTrue(pending_allowed.json()["available"])

        allowed = self.approved_client.get(url)
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertTrue(allowed.json()["available"])

        guest_denied = self.guest_client.get(url)
        self.assertEqual(guest_denied.status_code, 403, guest_denied.content)

        admin_challenges = self.admin_client.get("/api/v1/admin/challenges/")
        self.assertEqual(admin_challenges.status_code, 200, admin_challenges.content)
        self.assertIn("results", admin_challenges.json())
        admin_overview = self.admin_client.get("/api/v1/admin/overview/")
        self.assertEqual(admin_overview.status_code, 200, admin_overview.content)

        rows = scoring_services.leaderboard(self.event, public=True)
        usernames = {row["username"] for row in rows}
        self.assertIn("approved_player", usernames)
        self.assertIn("pending_player", usernames)
        pending_row = next(row for row in rows if row["username"] == "pending_player")
        self.assertEqual(pending_row["points"], 0)
        self.assertEqual(pending_row["solves"], 0)

    @override_settings(DEVELOPMENT_MODE=True)
    def test_development_mode_keeps_pending_competitor_testing_access(self):
        url = f"/api/v1/competition/challenges/?event={self.event.slug}"
        allowed = self.pending_client.get(url)
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertTrue(allowed.json()["available"])

        approved = self.approved_client.get(url)
        self.assertEqual(approved.status_code, 200, approved.content)

    @override_settings(DEVELOPMENT_MODE=True, DJANGO_SECURE_COOKIES=False)
    def test_development_mode_preserves_admin_challenge_management(self):
        response = self.admin_client.get("/api/v1/admin/challenges/")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertIn("results", response.json())
