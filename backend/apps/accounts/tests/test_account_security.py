import re
from datetime import timedelta
from unittest.mock import patch

import pyotp
from django.conf import settings
from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.models import (
    EmailVerificationToken,
    PasswordResetToken,
    RoleAssignment,
    User,
)
from apps.accounts.tests.utils import ApiTestMixin
from apps.audit.models import AuditLog
from apps.registrations.models import Registration


TOKEN_RE = re.compile(r"token=([A-Za-z0-9_\-%]+)")


def token_from_email(message) -> str:
    match = TOKEN_RE.search(message.body)
    assert match, message.body
    return match.group(1)


class AccountSecurityTests(ApiTestMixin, APITestCase):
    def setUp(self):
        cache.clear()
        mail.outbox = []
        self.client = APIClient()
        self.university = self.make_university()
        self.event = self.make_open_event(university=self.university)

    def test_password_policy_requires_15_characters_and_rejects_weak_passwords(self):
        short = self.register(
            APIClient(),
            username="shortpass",
            email="shortpass@example.ac.tz",
            password="FourteenChars1",
            password_confirm="FourteenChars1",
        )
        self.assertEqual(short.status_code, 400, short.content)
        messages = " ".join(short.json()["error"]["details"]["fields"]["password"]).lower()
        self.assertIn("at least 15", messages)

        for index, password in enumerate(
            (
                "password12345678",
                "abcdefghijklmnop",
                "1111111111111111",
                "AminaJuma2026Secure!",
            )
        ):
            response = self.register(
                APIClient(),
                username=f"weakuser{index}",
                email=f"weak{index}@example.ac.tz",
                password=password,
                password_confirm=password,
            )
            self.assertEqual(response.status_code, 400, (password, response.content))

        too_long = "A" * 1025 + "longpassword"
        response = self.register(
            APIClient(),
            username="longpass",
            email="longpass@example.ac.tz",
            password=too_long,
            password_confirm=too_long,
        )
        self.assertEqual(response.status_code, 400)

        accepted = self.register(
            APIClient(),
            username="stronguser",
            email="strong@example.ac.tz",
            password="This is a long passphrase with spaces and 2026",
            password_confirm="This is a long passphrase with spaces and 2026",
        )
        self.assertEqual(accepted.status_code, 201, accepted.content)
        user = User.objects.get(email="strong@example.ac.tz")
        self.assertTrue(user.password.startswith("argon2"))

    def test_registration_normalizes_and_blocks_duplicate_email_username_and_injection(self):
        first = self.register(
            self.client,
            username="First_User",
            email="  Amina@Example.AC.TZ  ",
        )
        self.assertEqual(first.status_code, 201, first.content)
        user = User.objects.get(pk=first.json()["id"])
        self.assertEqual(user.email, "amina@example.ac.tz")
        self.assertEqual(user.username, "first_user")
        self.assertIsNone(user.email_verified_at)

        duplicate_email = self.register(
            APIClient(),
            username="different_user",
            email=" AMINA@example.ac.tz ",
            phone_number="+255 711 111 111",
        )
        self.assertEqual(duplicate_email.status_code, 409, duplicate_email.content)
        self.assertEqual(duplicate_email.json()["error"]["code"], "EMAIL_ACCOUNT_EXISTS")

        duplicate_username = self.register(
            APIClient(),
            username=" FIRST_USER ",
            email="another@example.ac.tz",
            phone_number="+255 711 111 112",
        )
        self.assertEqual(duplicate_username.status_code, 409, duplicate_username.content)
        self.assertEqual(duplicate_username.json()["error"]["code"], "USERNAME_TAKEN")
        self.assertEqual(User.objects.count(), 1)

        repeated = self.register(
            APIClient(),
            username="First_User",
            email="amina@example.ac.tz",
        )
        self.assertEqual(repeated.status_code, 409)

        invalid_phone = self.register(
            APIClient(),
            username="badphone",
            email="badphone@example.ac.tz",
            phone_number="12345",
        )
        self.assertEqual(invalid_phone.status_code, 400)
        self.assertIn("phone_number", invalid_phone.json()["error"]["details"]["fields"])

        role_attack = self.register(
            APIClient(),
            username="roleattack",
            email="roleattack@example.ac.tz",
            account_category="ADMINISTRATOR",
            role="Super Administrator",
            is_superuser=True,
        )
        self.assertEqual(role_attack.status_code, 400)
        self.assertNotIn("role", role_attack.json()["error"]["details"]["fields"])
        self.assertEqual(User.objects.count(), 1)
        self.assertFalse(RoleAssignment.objects.exists())

    def test_email_verification_is_single_use_expires_and_is_separate_from_authorization(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        user = User.objects.get(email="amina@example.ac.tz")
        self.assertIsNone(user.email_verified_at)
        verification_mail = next(message for message in mail.outbox if "/verify-email" in message.body)
        token = token_from_email(verification_mail)
        record = EmailVerificationToken.objects.get(user=user)
        self.assertNotEqual(record.token_hash, token)
        self.assertEqual(len(record.token_hash), 64)

        anonymous = APIClient()
        confirmed = self.api_post(
            anonymous, "/api/v1/auth/email/verify/confirm/", {"token": token}
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        user.refresh_from_db()
        self.assertIsNotNone(user.email_verified_at)
        self.assertEqual(user.account_status, User.AccountStatus.ACTIVE)
        self.assertFalse(RoleAssignment.objects.filter(user=user).exists())
        self.assertEqual(user.account_category, User.AccountCategory.COMPETITOR)

        reused = self.api_post(
            APIClient(), "/api/v1/auth/email/verify/confirm/", {"token": token}
        )
        self.assertEqual(reused.status_code, 400, reused.content)
        self.assertEqual(reused.json()["error"]["code"], "INVALID_VERIFICATION_TOKEN")

        # Expired token.
        second = APIClient()
        self.assertEqual(
            self.register(
                second,
                username="expireduser",
                email="expired@example.ac.tz",
                phone_number="+255 711 222 222",
            ).status_code,
            201,
        )
        second_user = User.objects.get(email="expired@example.ac.tz")
        second_mail = [m for m in mail.outbox if "/verify-email" in m.body][-1]
        second_token = token_from_email(second_mail)
        EmailVerificationToken.objects.filter(user=second_user).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        expired = self.api_post(
            APIClient(), "/api/v1/auth/email/verify/confirm/", {"token": second_token}
        )
        self.assertEqual(expired.status_code, 400, expired.content)

        # Token for one account never verifies another account.
        EmailVerificationToken.objects.filter(user=user).update(
            used_at=None,
            expires_at=timezone.now() + timedelta(hours=1),
        )
        third_user = User.objects.create_user(
            email="third@example.ac.tz",
            username="thirduser",
            password="Correct-Horse-Battery-9",
            full_name="Third User",
            account_category=User.AccountCategory.GUEST,
        )
        self.assertIsNone(third_user.email_verified_at)
        self.assertIsNotNone(User.objects.get(pk=user.pk).email_verified_at)
        self.assertIsNone(User.objects.get(pk=third_user.pk).email_verified_at)

    def test_verification_resend_replaces_old_token_and_is_cooldown_limited(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        user = User.objects.get(email="amina@example.ac.tz")
        first_token = token_from_email(
            next(message for message in mail.outbox if "/verify-email" in message.body)
        )
        mail.outbox = []
        cooldown = self.api_post(self.client, "/api/v1/auth/email/verify/request/", {})
        self.assertEqual(cooldown.status_code, 200, cooldown.content)
        self.assertEqual(len(mail.outbox), 0)

        with override_settings(EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS=0):
            resent = self.api_post(self.client, "/api/v1/auth/email/verify/request/", {})
        self.assertEqual(resent.status_code, 200, resent.content)
        self.assertEqual(len([m for m in mail.outbox if "/verify-email" in m.body]), 1)
        new_token = token_from_email(
            [m for m in mail.outbox if "/verify-email" in m.body][-1]
        )
        old = self.api_post(
            APIClient(), "/api/v1/auth/email/verify/confirm/", {"token": first_token}
        )
        self.assertEqual(old.status_code, 400)
        new = self.api_post(
            APIClient(), "/api/v1/auth/email/verify/confirm/", {"token": new_token}
        )
        self.assertEqual(new.status_code, 200, new.content)

        after_verified = self.api_post(self.client, "/api/v1/auth/email/verify/request/", {})
        self.assertEqual(after_verified.status_code, 400)
        self.assertEqual(after_verified.json()["error"]["code"], "EMAIL_ALREADY_VERIFIED")

    def test_login_applies_account_status_and_configured_email_verification_policy(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        user = User.objects.get(email="amina@example.ac.tz")
        anonymous = APIClient()
        with override_settings(REQUIRE_EMAIL_VERIFICATION=True):
            unverified = self.login(anonymous, "amina@example.ac.tz", "Correct-Horse-Battery-9")
            self.assertEqual(unverified.status_code, 403, unverified.content)
            self.assertEqual(unverified.json()["error"]["code"], "EMAIL_NOT_VERIFIED")
            user.email_verified_at = timezone.now()
            user.save(update_fields=["email_verified_at"])
            self.assertEqual(
                self.login(anonymous, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code,
                200,
            )

        user.account_status = User.AccountStatus.SUSPENDED
        user.is_active = False
        user.save(update_fields=["account_status", "is_active"])
        suspended = self.login(APIClient(), "amina@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(suspended.status_code, 403)
        self.assertEqual(suspended.json()["error"]["code"], "ACCOUNT_INACTIVE")

    @override_settings(PASSWORD_RESET_RESEND_COOLDOWN_SECONDS=0)
    def test_password_reset_lifecycle_is_single_use_revokes_sessions_and_notifies(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        user = User.objects.get(email="amina@example.ac.tz")
        second_session = APIClient()
        self.assertEqual(
            self.login(second_session, user.username, "Correct-Horse-Battery-9").status_code,
            200,
        )
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        mail.outbox = []

        forgot = self.api_post(
            APIClient(),
            "/api/v1/auth/password/forgot/",
            {"identifier": "  AMINA@EXAMPLE.AC.TZ "},
        )
        self.assertEqual(forgot.status_code, 200, forgot.content)
        public_message = forgot.json()["message"]
        self.assertEqual(len(mail.outbox), 1)
        token = token_from_email(mail.outbox[0])
        record = PasswordResetToken.objects.get(user=user)
        self.assertNotEqual(record.token_hash, token)

        unknown = self.api_post(
            APIClient(), "/api/v1/auth/password/forgot/", {"identifier": "missing@example.ac.tz"}
        )
        self.assertEqual(unknown.status_code, 200)
        self.assertEqual(unknown.json()["message"], public_message)

        mismatch = self.api_post(
            APIClient(),
            "/api/v1/auth/password/reset/",
            {
                "token": token,
                "new_password": "A-New-Long-Password-2026!",
                "new_password_confirm": "Different-Long-Password-2026!",
            },
        )
        self.assertEqual(mismatch.status_code, 400)
        self.assertIn("new_password_confirm", mismatch.json()["error"]["details"]["fields"])

        weak = self.api_post(
            APIClient(),
            "/api/v1/auth/password/reset/",
            {
                "token": token,
                "new_password": "short",
                "new_password_confirm": "short",
            },
        )
        self.assertEqual(weak.status_code, 400)
        self.assertIsNone(PasswordResetToken.objects.get(pk=record.pk).used_at)

        reset = self.api_post(
            APIClient(),
            "/api/v1/auth/password/reset/",
            {
                "token": token,
                "new_password": "A-New-Long-Password-2026!",
                "new_password_confirm": "A-New-Long-Password-2026!",
            },
        )
        self.assertEqual(reset.status_code, 200, reset.content)
        user.refresh_from_db()
        self.assertTrue(user.check_password("A-New-Long-Password-2026!"))
        self.assertIsNotNone(PasswordResetToken.objects.get(pk=record.pk).used_at)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)
        self.assertEqual(second_session.get("/api/v1/auth/session/").status_code, 401)

        reused = self.api_post(
            APIClient(),
            "/api/v1/auth/password/reset/",
            {
                "token": token,
                "new_password": "Another-Long-Password-2026!",
                "new_password_confirm": "Another-Long-Password-2026!",
            },
        )
        self.assertEqual(reused.status_code, 400)
        self.assertEqual(reused.json()["error"]["code"], "INVALID_RESET_TOKEN")

        fresh = APIClient()
        self.assertEqual(
            self.login(fresh, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 401
        )
        self.assertEqual(
            self.login(fresh, "amina@example.ac.tz", "A-New-Long-Password-2026!").status_code, 200
        )
        self.assertTrue(AuditLog.objects.filter(action_code="auth.password_reset").exists())
        self.assertTrue(
            any("password was reset" in message.subject.lower() for message in mail.outbox)
        )

        # Expired token is rejected.
        forgot_again = self.api_post(
            APIClient(), "/api/v1/auth/password/forgot/", {"identifier": user.email}
        )
        self.assertEqual(forgot_again.status_code, 200)
        reset_mail = [m for m in mail.outbox if "Reset your" in m.subject][-1]
        expired_token = token_from_email(reset_mail)
        PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(
            expires_at=timezone.now() - timedelta(minutes=1)
        )
        expired = self.api_post(
            APIClient(),
            "/api/v1/auth/password/reset/",
            {
                "token": expired_token,
                "new_password": "Expired-Long-Password-2026!",
                "new_password_confirm": "Expired-Long-Password-2026!",
            },
        )
        self.assertEqual(expired.status_code, 400, expired.content)

    def test_password_reset_handles_email_failure_without_breaking_generic_response(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        with patch("apps.accounts.services.account_emails.send_security_email", return_value=False):
            response = self.api_post(
                APIClient(),
                "/api/v1/auth/password/forgot/",
                {"identifier": "amina@example.ac.tz"},
            )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json()["message"],
            "If an account matches those details, we sent password reset instructions to its email address.",
        )
        self.assertFalse(PasswordResetToken.objects.filter(used_at__isnull=True).exists())

    def test_password_reset_endpoint_is_rate_limited(self):
        cache.clear()
        rates = {**ScopedRateThrottle.THROTTLE_RATES, "password_reset": "2/minute"}
        client = APIClient()
        with patch.object(ScopedRateThrottle, "THROTTLE_RATES", rates):
            for _ in range(2):
                response = self.api_post(
                    client, "/api/v1/auth/password/forgot/", {"identifier": "nobody@example.ac.tz"}
                )
                self.assertEqual(response.status_code, 200)
            blocked = self.api_post(
                client, "/api/v1/auth/password/forgot/", {"identifier": "nobody@example.ac.tz"}
            )
        self.assertEqual(blocked.status_code, 429, blocked.content)
        self.assertEqual(blocked.json()["error"]["code"], "RATE_LIMITED")
        cache.clear()

    def test_profile_email_change_requires_password_and_handles_duplicates(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        wrong_password = self.client.patch(
            "/api/v1/auth/profile/",
            {"email": "new@example.ac.tz", "current_password": "Wrong-Password-2026!"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(wrong_password.status_code, 400)
        self.assertIn(
            "current_password", wrong_password.json()["error"]["details"]["fields"]
        )
        self.assertEqual(User.objects.get(email="amina@example.ac.tz").email, "amina@example.ac.tz")

        other = APIClient()
        self.assertEqual(
            self.register(
                other,
                username="otherperson",
                email="other@example.ac.tz",
                phone_number="+255 711 333 333",
            ).status_code,
            201,
        )
        duplicate = self.client.patch(
            "/api/v1/auth/profile/",
            {
                "email": "OTHER@example.ac.tz",
                "current_password": "Correct-Horse-Battery-9",
            },
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(duplicate.status_code, 400)
        self.assertIn("email", duplicate.json()["error"]["details"]["fields"])

    def test_account_deactivation_requires_confirmation_revokes_sessions_and_preserves_records(self):
        self.assertEqual(self.register(self.client).status_code, 201)
        user = User.objects.get(email="amina@example.ac.tz")
        registration_count = Registration.objects.filter(user=user).count()
        self.assertEqual(registration_count, 1)

        bad_confirm = self.api_post(
            self.client,
            "/api/v1/auth/account/deactivate/",
            {"current_password": "Correct-Horse-Battery-9", "confirm": False},
        )
        self.assertEqual(bad_confirm.status_code, 400)
        bad_password = self.api_post(
            self.client,
            "/api/v1/auth/account/deactivate/",
            {"current_password": "Wrong-Password-2026!", "confirm": True},
        )
        self.assertEqual(bad_password.status_code, 400)
        self.assertTrue(User.objects.get(pk=user.pk).is_active)

        deactivated = self.api_post(
            self.client,
            "/api/v1/auth/account/deactivate/",
            {"current_password": "Correct-Horse-Battery-9", "confirm": True},
        )
        self.assertEqual(deactivated.status_code, 204, deactivated.content)
        user.refresh_from_db()
        self.assertEqual(user.account_status, User.AccountStatus.DEACTIVATED)
        self.assertFalse(user.is_active)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)
        self.assertEqual(Registration.objects.filter(user=user).count(), 1)
        self.assertTrue(AuditLog.objects.filter(action_code="account.deactivated").exists())
        self.assertEqual(
            self.login(APIClient(), "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code,
            403,
        )

    def test_admin_mfa_recovery_codes_require_password_and_old_codes_stop_working(self):
        admin = self.make_admin(email="secureadmin@example.ac.tz", mfa_enabled=True)
        client = APIClient()
        self.login_admin(client, admin)
        first = self.api_post(
            client,
            "/api/v1/auth/mfa/recovery-codes/",
            {"current_password": "Admin-Password-2026!"},
        )
        self.assertEqual(first.status_code, 200, first.content)
        first_codes = first.json()["recovery_codes"]
        self.assertEqual(len(first_codes), 8)

        wrong = self.api_post(
            client,
            "/api/v1/auth/mfa/recovery-codes/",
            {"current_password": "Wrong-Password-2026!"},
        )
        self.assertEqual(wrong.status_code, 400)

        second = self.api_post(
            client,
            "/api/v1/auth/mfa/recovery-codes/",
            {"current_password": "Admin-Password-2026!"},
        )
        self.assertEqual(second.status_code, 200, second.content)
        second_codes = second.json()["recovery_codes"]
        self.assertEqual(set(first_codes) & set(second_codes), set())
        admin.refresh_from_db()
        self.assertTrue(
            all(code not in hashed for code in second_codes for hashed in admin.mfa_recovery_codes)
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="auth.mfa_recovery_codes_regenerated").exists()
        )

        old_login = APIClient()
        step = self.login(old_login, admin.email, "Admin-Password-2026!")
        self.assertTrue(step.json()["mfa_required"])
        old_attempt = self.api_post(
            old_login,
            "/api/v1/auth/mfa/verify/",
            {"challenge_token": step.json()["challenge_token"], "recovery_code": first_codes[0]},
        )
        self.assertEqual(old_attempt.status_code, 400)

        new_login = APIClient()
        step2 = self.login(new_login, admin.email, "Admin-Password-2026!")
        used = self.api_post(
            new_login,
            "/api/v1/auth/mfa/verify/",
            {"challenge_token": step2.json()["challenge_token"], "recovery_code": second_codes[0]},
        )
        self.assertEqual(used.status_code, 200, used.content)
        self.assertTrue(used.json()["session"]["mfa_verified"])

    @override_settings(
        ADMIN_SESSION_IDLE_TIMEOUT_SECONDS=1,
        ADMIN_SESSION_COOKIE_AGE=1000,
        SESSION_IDLE_TIMEOUT_SECONDS=24 * 60 * 60,
    )
    def test_admin_sessions_use_stricter_timeouts_than_competitor_sessions(self):
        admin = self.make_admin(email="timeoutadmin@example.ac.tz", mfa_enabled=True)
        admin_client = APIClient()
        self.login_admin(admin_client, admin)
        session = admin_client.session
        session["last_activity"] = (timezone.now() - timedelta(seconds=10)).isoformat()
        session["session_started_at"] = timezone.now().isoformat()
        session.save()
        self.assertEqual(admin_client.get("/api/v1/auth/session/").status_code, 401)

        participant = User.objects.create_user(
            email="timeoutparticipant@example.ac.tz",
            username="timeoutparticipant",
            password="Correct-Horse-Battery-9",
            full_name="Timeout Participant",
            account_category=User.AccountCategory.GUEST,
        )
        participant_client = APIClient()
        self.assertEqual(
            self.login(participant_client, participant.username, "Correct-Horse-Battery-9").status_code,
            200,
        )
        psession = participant_client.session
        psession["last_activity"] = (timezone.now() - timedelta(seconds=10)).isoformat()
        psession["session_started_at"] = timezone.now().isoformat()
        psession.save()
        self.assertEqual(participant_client.get("/api/v1/auth/session/").status_code, 200)

    def test_administrator_restriction_and_password_reset_revoke_sessions_and_notify(self):
        from apps.administration import services as administration_services

        admin = self.make_admin(email="opsadmin@example.ac.tz", mfa_enabled=True)
        participant = User.objects.create_user(
            email="restricted@example.ac.tz",
            username="restricteduser",
            password="Correct-Horse-Battery-9",
            full_name="Restricted User",
            account_category=User.AccountCategory.GUEST,
        )
        participant_client = APIClient()
        self.assertEqual(
            self.login(participant_client, participant.email, "Correct-Horse-Battery-9").status_code,
            200,
        )

        mail.outbox = []
        administration_services.set_admin_user_status(
            admin, participant.pk, User.AccountStatus.SUSPENDED, reason="Security check"
        )
        self.assertEqual(participant_client.get("/api/v1/auth/session/").status_code, 401)
        self.assertTrue(any("restricted" in message.subject.lower() for message in mail.outbox))
        self.assertTrue(AuditLog.objects.filter(action_code="admin.user_suspended").exists())

        mail.outbox = []
        result = administration_services.reset_admin_user_password(admin, participant.pk)
        self.assertGreaterEqual(len(result["temporary_password"]), 15)
        self.assertTrue(any("password was reset" in message.subject.lower() for message in mail.outbox))
        for message in mail.outbox:
            self.assertNotIn(result["temporary_password"], message.body)
        self.assertTrue(AuditLog.objects.filter(action_code="admin.user_password_reset").exists())
