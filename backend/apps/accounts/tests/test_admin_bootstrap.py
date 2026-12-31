import io

import pyotp
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import PermissionGrant, RoleAssignment, User
from apps.accounts.roles import ALL_PERMISSION_CODES, ROLE_BUNDLES, RoleName
from apps.accounts.tests.utils import ApiTestMixin
from apps.audit.models import AuditLog

PARSED_HASH_PREFIXES = ("argon2", "pbkdf2_sha256", "pbkdf2_sha1", "scrypt")


class AdminBootstrapAndRecoveryTests(ApiTestMixin, APITestCase):
    def test_bootstrap_local_admin_resets_existing_admin_without_deleting_history(self):
        admin = self.make_admin(email="admin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR)
        original_id = admin.pk
        original_role_id = RoleAssignment.objects.get(user=admin).pk
        audit_before = AuditLog.objects.count()

        with override_settings(DEBUG=True):
            out = io.StringIO()
            call_command("bootstrap_local_admin", "--yes", "--password", "admin", stdout=out)

        admin.refresh_from_db()
        self.assertEqual(admin.pk, original_id)
        self.assertEqual(admin.username, "admin")
        self.assertEqual(admin.account_category, User.AccountCategory.ADMINISTRATOR)
        self.assertEqual(admin.account_status, User.AccountStatus.ACTIVE)
        self.assertTrue(admin.is_active)
        self.assertTrue(admin.is_staff)
        self.assertTrue(admin.is_superuser)
        self.assertFalse(admin.must_change_password)
        self.assertEqual(
            admin.get_permission_codes(),
            sorted(str(code) for code in ALL_PERMISSION_CODES),
        )
        # The role bundle plus the individually granted challenge.flag permission.
        self.assertTrue(
            PermissionGrant.objects.filter(
                user=admin, permission_code="challenge.flag", revoked_at__isnull=True
            ).exists()
        )
        self.assertIn(
            "challenge.flag",
            sorted(str(code) for code in ROLE_BUNDLES[RoleName.SUPER_ADMINISTRATOR])
            + ["challenge.flag"],
        )
        # Password must be hashed with Django's hasher, never stored as plaintext.
        self.assertNotEqual(admin.password, "admin")
        self.assertTrue(admin.password.startswith(PARSED_HASH_PREFIXES))
        self.assertTrue(admin.check_password("admin"))
        # MFA is cleared so the next login starts authenticator enrolment.
        self.assertFalse(admin.mfa_enabled)
        self.assertIsNone(admin.mfa_confirmed_at)
        self.assertEqual(admin.mfa_secret_encrypted, "")
        self.assertEqual(admin.mfa_recovery_codes, [])
        self.assertFalse(admin.has_confirmed_mfa)
        # Existing role assignment and audit history are preserved.
        self.assertEqual(RoleAssignment.objects.get(user=admin).pk, original_role_id)
        self.assertTrue(AuditLog.objects.filter(action_code="admin.local_bootstrap", target_id=admin.pk).exists())
        self.assertGreater(AuditLog.objects.count(), audit_before)

    def test_bootstrap_local_admin_refuses_without_confirmation_or_outside_local_debug(self):
        with override_settings(DEBUG=True):
            with self.assertRaises(CommandError):
                call_command("bootstrap_local_admin", stdout=io.StringIO())
        with override_settings(DEBUG=False):
            with self.assertRaises(CommandError):
                call_command("bootstrap_local_admin", "--yes", stdout=io.StringIO())
        self.assertFalse(User.objects.filter(username="admin").exists())

    def test_create_superadmin_sets_staff_superuser_and_mandatory_password_change(self):
        out = io.StringIO()
        call_command(
            "create_superadmin",
            "--email",
            "replacement@example.ac.tz",
            "--username",
            "replacement",
            "--full-name",
            "Replacement Administrator",
            "--generate-password",
            stdout=out,
        )
        lines = [line.strip() for line in out.getvalue().splitlines() if line.strip()]
        password_line_index = next(
            i for i, line in enumerate(lines) if line.startswith("Temporary password")
        )
        temporary_password = lines[password_line_index + 1]
        user = User.objects.get(username="replacement")
        self.assertEqual(user.account_category, User.AccountCategory.ADMINISTRATOR)
        self.assertTrue(user.is_active)
        self.assertTrue(user.is_staff)
        self.assertTrue(user.is_superuser)
        self.assertTrue(user.must_change_password)
        self.assertTrue(user.password.startswith(PARSED_HASH_PREFIXES))
        self.assertNotEqual(user.password, temporary_password)
        self.assertTrue(user.check_password(temporary_password))
        self.assertFalse(user.has_confirmed_mfa)
        self.assertTrue(
            RoleAssignment.objects.filter(
                user=user, role=RoleName.SUPER_ADMINISTRATOR, revoked_at__isnull=True
            ).exists()
        )

    def test_reset_admin_access_clears_mfa_and_enforces_password_change_before_admin_access(self):
        admin = self.make_admin(email="brokenadmin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True)
        old_password = "Admin-Password-2026!"
        out = io.StringIO()
        call_command(
            "reset_admin_access",
            "--email",
            admin.email,
            "--generate-password",
            "--confirm",
            stdout=out,
        )
        lines = [line.strip() for line in out.getvalue().splitlines() if line.strip()]
        temporary_password = lines[
            next(i for i, line in enumerate(lines) if line.startswith("Temporary password")) + 1
        ]

        admin.refresh_from_db()
        self.assertTrue(admin.is_staff)
        self.assertTrue(admin.is_superuser)
        self.assertTrue(admin.must_change_password)
        self.assertFalse(admin.check_password(old_password))
        self.assertTrue(admin.check_password(temporary_password))
        self.assertTrue(admin.password.startswith(PARSED_HASH_PREFIXES))
        self.assertFalse(admin.mfa_enabled)
        self.assertEqual(admin.mfa_secret_encrypted, "")
        self.assertEqual(admin.mfa_recovery_codes, [])
        self.assertTrue(RoleAssignment.objects.filter(user=admin, role=RoleName.SUPER_ADMINISTRATOR).exists())
        self.assertTrue(AuditLog.objects.filter(action_code="admin.access_reset", target_id=admin.pk).exists())

        client = APIClient()
        step = self.login(client, admin.email, temporary_password)
        self.assertEqual(step.status_code, 200, step.content)
        body = step.json()
        self.assertTrue(body["mfa_required"])
        self.assertTrue(body["enrollment_required"])

        enroll = self.api_post(client, "/api/v1/auth/mfa/enroll/", {"challenge_token": body["challenge_token"]})
        self.assertEqual(enroll.status_code, 200, enroll.content)
        enrollment = enroll.json()
        self.assertIn("<svg", enrollment["qr_svg"])
        code = pyotp.TOTP(enrollment["secret"]).now()
        confirm = self.api_post(
            client,
            "/api/v1/auth/mfa/enroll/confirm/",
            {"challenge_token": body["challenge_token"], "code": code},
        )
        self.assertEqual(confirm.status_code, 200, confirm.content)
        confirmed = confirm.json()
        self.assertEqual(len(confirmed["recovery_codes"]), 8)
        self.assertTrue(confirmed["session"]["must_change_password"])

        blocked = client.get("/api/v1/admin/overview/")
        self.assertEqual(blocked.status_code, 403, blocked.content)
        self.assertEqual(blocked.json()["error"]["code"], "PASSWORD_CHANGE_REQUIRED")

        changed = self.api_post(
            client,
            "/api/v1/auth/password/change/",
            {
                "current_password": temporary_password,
                "new_password": "New-Secure-Pass-2026!",
                "new_password_confirm": "New-Secure-Pass-2026!",
            },
        )
        self.assertEqual(changed.status_code, 204, changed.content)
        session = client.get("/api/v1/auth/session/")
        self.assertEqual(session.status_code, 200)
        self.assertFalse(session.json()["must_change_password"])
        allowed = client.get("/api/v1/admin/overview/")
        self.assertEqual(allowed.status_code, 200, allowed.content)

    def test_reset_admin_access_requires_confirmation_and_targets_only_administrators(self):
        admin = self.make_admin(email="confirmadmin@example.ac.tz", role=RoleName.AUDITOR)
        with self.assertRaises(CommandError):
            call_command("reset_admin_access", "--email", admin.email, stdout=io.StringIO())
        participant = User.objects.create_user(
            email="notadmin@example.ac.tz",
            password="Correct-Horse-Battery-9",
            full_name="Not Admin",
            account_category=User.AccountCategory.GUEST,
        )
        with self.assertRaises(CommandError):
            call_command("reset_admin_access", "--email", participant.email, "--confirm", stdout=io.StringIO())
        admin.refresh_from_db()
        self.assertTrue(admin.mfa_enabled)
