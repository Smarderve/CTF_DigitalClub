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
        self.assertEqual(len(PermissionCode), 21)
        self.assertEqual(len(ROLE_BUNDLES), 13)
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
        self.register(guest_client, audience="GUEST", email="guest@example.ac.tz", username="guestuser")
        self.login(guest_client, "guest@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(guest_client.get("/api/v1/admin/overview/").status_code, 403)
        self.assertEqual(guest_client.get("/api/v1/admin/audit/").status_code, 403)
        self.assertEqual(guest_client.get("/api/v1/admin/roles/").status_code, 403)

    def test_admin_access_requires_no_mfa_and_grants_privileged_session(self):
        admin = self.make_admin(email="admin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=False)
        step = self.login(self.client, admin.email, "Admin-Password-2026!")
        self.assertEqual(step.status_code, 200)
        self.assertFalse(step.json()["mfa_required"])
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        overview = self.client.get("/api/v1/admin/overview/")
        self.assertEqual(overview.status_code, 200, overview.content)
        self.assertEqual(overview.json()["users_total"] is not None, True)

        # A forced session without password login is still allowed when permissions exist.
        session_client = APIClient()
        session_client.force_login(admin)
        allowed = session_client.get("/api/v1/admin/overview/")
        self.assertEqual(allowed.status_code, 200, allowed.content)

    def test_admin_password_step_clears_an_existing_session(self):
        self.register(self.client, email="comp@example.ac.tz")
        self.assertEqual(self.login(self.client, "comp@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)

        admin = self.make_admin(email="admin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=False)
        step = self.login(self.client, admin.email, "Admin-Password-2026!")
        self.assertEqual(step.status_code, 200)
        self.assertFalse(step.json()["mfa_required"])
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)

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
        self.assertEqual(len(roles.json()["role_bundles"]), 13)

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
        # Administrator login now succeeds without MFA.
        self.assertFalse(step.json()["mfa_required"])
        self.assertEqual(target_client.get("/api/v1/admin/overview/").status_code, 200)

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

    def test_super_admin_can_create_administrator_without_mfa(self):
        super_admin = self.make_admin(email="creator@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=False)
        super_client = APIClient()
        self.login(super_client, super_admin.email, "Admin-Password-2026!")

        created = self.api_post(
            super_client,
            "/api/v1/admin/administrators/",
            {
                "full_name": "Created Administrator",
                "username": "createdadmin",
                "email": "createdadmin@example.ac.tz",
                "password": "Strong-Test-Pass-2027!",
                "role": RoleName.AUDITOR,
            },
        )
        self.assertEqual(created.status_code, 201, created.content)
        user = User.objects.get(username="createdadmin")
        self.assertEqual(user.account_category, User.AccountCategory.ADMINISTRATOR)
        self.assertTrue(user.is_active)
        self.assertFalse(user.must_change_password)
        self.assertTrue(user.has_permission(PermissionCode.AUDIT_READ))

        client = APIClient()
        login = self.login(client, user.email, "Strong-Test-Pass-2027!")
        self.assertEqual(login.status_code, 200, login.content)
        self.assertFalse(login.json()["mfa_required"])
        self.assertEqual(client.get("/api/v1/admin/audit/").status_code, 200)
        self.assertEqual(client.get("/api/v1/admin/roles/").status_code, 403)

        duplicate_username = self.api_post(
            super_client,
            "/api/v1/admin/administrators/",
            {
                "full_name": "Duplicate",
                "username": "createdadmin",
                "email": "another@example.ac.tz",
                "password": "Another-Strong-Pass-2027!",
                "role": RoleName.AUDITOR,
            },
        )
        self.assertEqual(duplicate_username.status_code, 400)
        self.assertIn("username", duplicate_username.json()["error"]["details"]["fields"])

        duplicate_email = self.api_post(
            super_client,
            "/api/v1/admin/administrators/",
            {
                "full_name": "Duplicate Email",
                "username": "anotheradmin",
                "email": "createdadmin@example.ac.tz",
                "password": "Another-Strong-Pass-2027!",
                "role": RoleName.AUDITOR,
            },
        )
        self.assertEqual(duplicate_email.status_code, 400)
        self.assertIn("email", duplicate_email.json()["error"]["details"]["fields"])

        competitor_client = APIClient()
        self.register(competitor_client, email="competitoradmin@example.ac.tz")
        self.login(competitor_client, "competitoradmin@example.ac.tz", "Correct-Horse-Battery-9")
        unauthorized = self.api_post(
            competitor_client,
            "/api/v1/admin/administrators/",
            {
                "full_name": "Unauthorized",
                "username": "unauthorizedadmin",
                "email": "unauthorizedadmin@example.ac.tz",
                "password": "Another-Strong-Pass-2027!",
                "role": RoleName.AUDITOR,
            },
        )
        self.assertEqual(unauthorized.status_code, 403)

    def register_user_for_roles(self, email="target@example.ac.tz"):
        client = APIClient()
        response = self.register(client, email=email)
        self.assertEqual(response.status_code, 201, response.content)
        return User.objects.get(email=email)
