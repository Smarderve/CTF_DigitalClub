import pyotp
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts import mfa
from apps.accounts.models import User
from apps.accounts.roles import PermissionCode, ROLE_BUNDLES, RoleName
from apps.accounts.tests.utils import ApiTestMixin


class AuthorizationTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university()

    def test_permission_catalogue_and_role_bundles_match_approved_mapping(self):
        self.assertEqual(len(PermissionCode), 20)
        self.assertEqual(len(ROLE_BUNDLES), 8)
        self.assertNotIn(PermissionCode.CHALLENGE_FLAG, ROLE_BUNDLES[RoleName.CHALLENGE_MANAGER])
        self.assertNotIn(PermissionCode.CHALLENGE_FLAG, [c for codes in ROLE_BUNDLES.values() for c in codes])
        self.assertIn(PermissionCode.AUDIT_READ, ROLE_BUNDLES[RoleName.SUPER_ADMINISTRATOR])
        self.assertIn(PermissionCode.AUDIT_READ, ROLE_BUNDLES[RoleName.AUDITOR])
        for role, codes in ROLE_BUNDLES.items():
            if role not in (RoleName.SUPER_ADMINISTRATOR, RoleName.AUDITOR):
                self.assertNotIn(PermissionCode.AUDIT_READ, codes, role)

    def test_anonymous_and_competitor_and_guest_cannot_access_admin_endpoints(self):
        self.assertEqual(self.client.get("/api/v1/admin/overview/").status_code, 401)

        self.register(self.client, email="comp@example.ac.tz")
        self.login(self.client, "comp@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(self.client.get("/api/v1/admin/overview/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/admin/audit/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/admin/roles/").status_code, 403)
        self.api_post(self.client, "/api/v1/admin/roles/assign/", {"user_id": 1, "role": "Super Administrator"})
        self.assertEqual(self.client.get("/api/v1/admin/overview/").status_code, 403)

        guest_client = APIClient()
        self.register(guest_client, audience="GUEST", email="guest@example.ac.tz", username="guestuser", registration_number="GUEST/001")
        self.login(guest_client, "guest@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(guest_client.get("/api/v1/admin/overview/").status_code, 403)
        self.assertEqual(guest_client.get("/api/v1/admin/audit/").status_code, 403)
        self.assertEqual(guest_client.get("/api/v1/admin/roles/").status_code, 403)

    def test_admin_access_requires_confirmed_mfa_and_privileged_session(self):
        admin = self.make_admin(email="admin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True)
        # Password login alone does not create a session for an admin.
        step = self.login(self.client, admin.email, "Admin-Password-2026!")
        self.assertEqual(step.status_code, 200)
        self.assertTrue(step.json()["mfa_required"])
        self.assertFalse(step.json()["enrollment_required"])
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)
        self.assertEqual(self.client.get("/api/v1/admin/overview/").status_code, 401)

        # A session that lacks the MFA marker is refused even with a permission.
        session_client = APIClient()
        session_client.force_login(admin)
        denied = session_client.get("/api/v1/admin/overview/")
        self.assertEqual(denied.status_code, 403, denied.content)
        self.assertEqual(denied.json()["error"]["code"], "MFA_REQUIRED")

        # Full MFA login grants the privileged session.
        verified = self.login_admin(self.client, admin)
        self.assertEqual(verified.json()["session"]["user"]["account_category"], "ADMINISTRATOR")
        self.assertIn("admin.manage", verified.json()["session"]["permissions"])
        self.assertTrue(verified.json()["session"]["mfa_verified"])

    def test_admin_password_step_clears_an_existing_session(self):
        self.register(self.client, email="comp@example.ac.tz")
        self.assertEqual(self.login(self.client, "comp@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)

        admin = self.make_admin(email="admin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True)
        step = self.login(self.client, admin.email, "Admin-Password-2026!")
        self.assertEqual(step.status_code, 200)
        self.assertTrue(step.json()["mfa_required"])
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)

    def test_wrong_mfa_code_is_refused(self):
        admin = self.make_admin(email="admin@example.ac.tz", role=RoleName.AUDITOR, mfa_enabled=True)
        step = self.login(self.client, admin.email, "Admin-Password-2026!")
        challenge = step.json()["challenge_token"]
        wrong = self.api_post(
            self.client,
            "/api/v1/auth/mfa/verify/",
            {"challenge_token": challenge, "code": "000000"},
        )
        self.assertEqual(wrong.status_code, 400, wrong.content)
        self.assertEqual(wrong.json()["error"]["code"], "INVALID_MFA_CODE")
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)

    def test_admin_enrollment_and_recovery_code_flow(self):
        admin = self.make_admin(email="newadmin@example.ac.tz", role=RoleName.AUDITOR, mfa_enabled=False)
        step = self.login(self.client, admin.email, "Admin-Password-2026!")
        body = step.json()
        self.assertTrue(body["mfa_required"])
        self.assertTrue(body["enrollment_required"])
        challenge = body["challenge_token"]

        enroll = self.api_post(self.client, "/api/v1/auth/mfa/enroll/", {"challenge_token": challenge})
        self.assertEqual(enroll.status_code, 200, enroll.content)
        enrollment = enroll.json()
        self.assertIn("secret", enrollment)
        self.assertIn("otpauth_uri", enrollment)
        self.assertIn("<svg", enrollment["qr_svg"])

        code = pyotp.TOTP(enrollment["secret"]).now()
        confirm = self.api_post(
            self.client,
            "/api/v1/auth/mfa/enroll/confirm/",
            {"challenge_token": challenge, "code": code},
        )
        self.assertEqual(confirm.status_code, 200, confirm.content)
        confirmed = confirm.json()
        self.assertFalse(confirmed["mfa_required"])
        self.assertEqual(len(confirmed["recovery_codes"]), 8)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        admin.refresh_from_db()
        self.assertTrue(admin.mfa_enabled)
        self.assertIsNotNone(admin.mfa_confirmed_at)
        # Secret is encrypted at rest, not stored as plaintext base32.
        self.assertNotEqual(admin.mfa_secret_encrypted, enrollment["secret"])
        self.assertNotIn(enrollment["secret"], admin.mfa_secret_encrypted)
        # Recovery codes are stored hashed.
        self.assertTrue(all(code not in h for h in admin.mfa_recovery_codes for code in confirmed["recovery_codes"]))

        # Recovery code can complete a later login and cannot be reused.
        other = APIClient()
        step2 = self.login(other, admin.email, "Admin-Password-2026!")
        challenge2 = step2.json()["challenge_token"]
        recovery = confirmed["recovery_codes"][0]
        verify = self.api_post(
            other, "/api/v1/auth/mfa/verify/", {"challenge_token": challenge2, "recovery_code": recovery}
        )
        self.assertEqual(verify.status_code, 200, verify.content)
        self.assertEqual(other.get("/api/v1/auth/session/").status_code, 200)
        other.cookies.clear()
        step3 = self.login(other, admin.email, "Admin-Password-2026!")
        reused = self.api_post(
            other,
            "/api/v1/auth/mfa/verify/",
            {"challenge_token": step3.json()["challenge_token"], "recovery_code": recovery},
        )
        self.assertEqual(reused.status_code, 400)
        self.assertEqual(reused.json()["error"]["code"], "INVALID_MFA_CODE")

    def test_role_specific_permission_enforcement(self):
        competition = self.make_admin(email="manager@example.ac.tz", role=RoleName.COMPETITION_MANAGER)
        auditor = self.make_admin(email="auditor@example.ac.tz", role=RoleName.AUDITOR)

        manager_client = APIClient()
        self.login_admin(manager_client, competition)
        self.assertEqual(manager_client.get("/api/v1/admin/overview/").status_code, 200)
        self.assertEqual(manager_client.get("/api/v1/admin/audit/").status_code, 403)
        self.assertEqual(manager_client.get("/api/v1/admin/roles/").status_code, 403)
        self.assertEqual(
            self.api_post(manager_client, "/api/v1/admin/roles/assign/", {"user_id": 1, "role": "Auditor"}).status_code,
            403,
        )

        auditor_client = APIClient()
        self.login_admin(auditor_client, auditor)
        self.assertEqual(auditor_client.get("/api/v1/admin/overview/").status_code, 200)
        self.assertEqual(auditor_client.get("/api/v1/admin/audit/").status_code, 200)
        self.assertEqual(auditor_client.get("/api/v1/admin/roles/").status_code, 403)

    def test_only_super_admin_can_grant_or_revoke_roles_and_no_self_grant(self):
        super_admin = self.make_admin(email="super@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR)
        target = self.register_user_for_roles(email="target@example.ac.tz")
        super_client = APIClient()
        self.login_admin(super_client, super_admin)

        roles = super_client.get("/api/v1/admin/roles/")
        self.assertEqual(roles.status_code, 200)
        self.assertEqual(len(roles.json()["role_bundles"]), 8)

        granted = self.api_post(
            super_client,
            "/api/v1/admin/roles/assign/",
            {"user_id": target.pk, "role": RoleName.AUDITOR, "reason": "Audit support"},
        )
        self.assertEqual(granted.status_code, 201, granted.content)
        self.assertIn("audit.read", granted.json()["permissions"])
        target.refresh_from_db()
        self.assertTrue(target.has_permission("audit.read"))
        self.assertTrue(target.is_administrator)

        # Target now has audit.read: not enough for role management.
        target_client = APIClient()
        step = self.login(target_client, target.email, "Correct-Horse-Battery-9")
        # target is now an administrator, so MFA is required before any admin endpoint.
        self.assertTrue(step.json()["mfa_required"])
        self.assertTrue(step.json()["enrollment_required"])

        # challenge.flag can be granted individually, but never by self-grant.
        flag_grant = self.api_post(
            super_client,
            "/api/v1/admin/roles/assign/",
            {"user_id": target.pk, "permission_code": PermissionCode.CHALLENGE_FLAG},
        )
        self.assertEqual(flag_grant.status_code, 201, flag_grant.content)
        self.assertIn("challenge.flag", flag_grant.json()["permissions"])

        self_grant = self.api_post(
            super_client,
            "/api/v1/admin/roles/assign/",
            {"user_id": super_admin.pk, "role": RoleName.AUDITOR},
        )
        self.assertEqual(self_grant.status_code, 403)
        self.assertEqual(self_grant.json()["error"]["code"], "SELF_GRANT")

        revoked = self.api_post(
            super_client,
            "/api/v1/admin/roles/revoke/",
            {"user_id": target.pk, "role": RoleName.AUDITOR, "reason": "No longer needed"},
        )
        self.assertEqual(revoked.status_code, 200, revoked.content)
        self.assertNotIn("audit.read", revoked.json()["permissions"])
        target.refresh_from_db()
        target.clear_permission_cache()
        self.assertFalse(target.has_permission("audit.read"))

    def register_user_for_roles(self, email="target@example.ac.tz"):
        client = APIClient()
        response = self.register(client, email=email)
        self.assertEqual(response.status_code, 201, response.content)
        return User.objects.get(email=email)
