from datetime import timedelta

from django.conf import settings
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import LoginAttempt, User
from apps.accounts.tests.utils import ApiTestMixin


class AuthenticationTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university()
        self.register(self.client)
        self.client.cookies.clear()

    def test_successful_login_and_session_retrieval(self):
        response = self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertFalse(body["mfa_required"])
        session = body["session"]
        self.assertEqual(session["user"]["email"], "amina@example.ac.tz")
        self.assertEqual(session["user"]["account_category"], "COMPETITOR")
        self.assertEqual(session["university"]["short_name"], "KIUT")
        self.assertEqual(session["permissions"], [])
        self.assertFalse(session["is_administrator"])

        cookie = response.cookies.get(settings.SESSION_COOKIE_NAME)
        self.assertIsNotNone(cookie)
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")

        me = self.client.get("/api/v1/auth/session/")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["user"]["email"], "amina@example.ac.tz")

    def test_session_cookie_is_secure_when_configured(self):
        with override_settings(SESSION_COOKIE_SECURE=True):
            client = APIClient()
            self.register(client, email="secure@example.ac.tz", username="secureuser")
            client.cookies.clear()
            response = self.login(client, "secure@example.ac.tz", "Correct-Horse-Battery-9")
            self.assertEqual(response.status_code, 200)
            cookie = response.cookies.get(settings.SESSION_COOKIE_NAME)
            self.assertTrue(cookie["secure"])

    def test_invalid_login_is_generic_and_does_not_reveal_account(self):
        wrong_password = self.login(self.client, "amina@example.ac.tz", "Wrong-Password-1234")
        unknown_email = self.login(self.client, "nobody@example.ac.tz", "Wrong-Password-1234")
        self.assertEqual(wrong_password.status_code, 401)
        self.assertEqual(unknown_email.status_code, 401)
        self.assertEqual(wrong_password.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(unknown_email.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(wrong_password.json()["error"]["message"], unknown_email.json()["error"]["message"])
        self.assertEqual(wrong_password.json()["error"]["message"], "Incorrect username, email or password.")
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)

    def test_login_validation_reports_missing_fields_and_malformed_email(self):
        missing_identifier = self.api_post(
            self.client, "/api/v1/auth/login/", {"identifier": "", "password": "Correct-Horse-Battery-9"}
        )
        self.assertEqual(missing_identifier.status_code, 400)
        self.assertEqual(missing_identifier.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(
            missing_identifier.json()["error"]["details"]["fields"]["identifier"],
            ["Enter your username or email address."],
        )

        missing_password = self.api_post(
            self.client, "/api/v1/auth/login/", {"identifier": "amina@example.ac.tz", "password": ""}
        )
        self.assertEqual(missing_password.status_code, 400)
        self.assertEqual(
            missing_password.json()["error"]["details"]["fields"]["password"],
            ["Enter your password."],
        )

        malformed_email = self.api_post(
            self.client, "/api/v1/auth/login/", {"identifier": "amina@", "password": "Correct-Horse-Battery-9"}
        )
        self.assertEqual(malformed_email.status_code, 400)
        self.assertEqual(malformed_email.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(
            malformed_email.json()["error"]["details"]["fields"]["identifier"],
            ["Enter a valid email address."],
        )

    def test_unknown_username_and_wrong_password_share_the_same_auth_response(self):
        unknown_username = self.login(self.client, "nobody_here", "Wrong-Password-1234")
        wrong_password = self.login(self.client, "amina", "Wrong-Password-1234")
        self.assertEqual(unknown_username.status_code, 401)
        self.assertEqual(wrong_password.status_code, 401)
        self.assertEqual(unknown_username.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(wrong_password.json()["error"]["code"], "INVALID_CREDENTIALS")
        self.assertEqual(unknown_username.json()["error"]["message"], wrong_password.json()["error"]["message"])
        self.assertNotIn("registered", unknown_username.json()["error"]["message"].lower())

    def test_logout_invalidates_session(self):
        self.assertEqual(self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        response = self.api_post(self.client, "/api/v1/auth/logout/")
        self.assertEqual(response.status_code, 204, response.content)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)

    def test_new_login_rotates_session_key(self):
        first = self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9")
        first_key = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        self.api_post(self.client, "/api/v1/auth/logout/")
        second = self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(second.status_code, 200)
        second_key = self.client.cookies[settings.SESSION_COOKIE_NAME].value
        self.assertNotEqual(first_key, second_key)

    def test_csrf_required_on_state_changing_requests(self):
        # CSRF cookie obtained, but header omitted -> refused
        self.csrf_token(self.client)
        missing = self.client.post(
            "/api/v1/auth/login/",
            {"identifier": "amina@example.ac.tz", "password": "Correct-Horse-Battery-9"},
            format="json",
        )
        self.assertEqual(missing.status_code, 403, missing.content)
        self.assertEqual(missing.json()["error"]["code"], "CSRF_FAILED")

        # Registration without CSRF token is also refused
        fresh = APIClient()
        no_csrf = fresh.post("/api/v1/auth/register/", self.register_payload(email="x@example.ac.tz", username="xuser"), format="json")
        self.assertEqual(no_csrf.status_code, 403)
        self.assertEqual(no_csrf.json()["error"]["code"], "CSRF_FAILED")

        # With the header the same request succeeds
        self.csrf_token(self.client)
        ok = self.api_post(
            self.client,
            "/api/v1/auth/login/",
            {"identifier": "amina@example.ac.tz", "password": "Correct-Horse-Battery-9"},
        )
        self.assertEqual(ok.status_code, 200)

    def test_authenticated_state_change_requires_csrf(self):
        self.assertEqual(self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        self.csrf_token(self.client)
        response = self.client.post("/api/v1/auth/logout/", {}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)

    def test_password_change_invalidates_other_sessions(self):
        other = APIClient()
        self.assertEqual(self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        self.assertEqual(self.login(other, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        self.assertEqual(other.get("/api/v1/auth/session/").status_code, 200)

        changed = self.api_post(
            self.client,
            "/api/v1/auth/password/change/",
            {
                "current_password": "Correct-Horse-Battery-9",
                "new_password": "New-Correct-Horse-77",
                "new_password_confirm": "New-Correct-Horse-77",
            },
        )
        self.assertEqual(changed.status_code, 204, changed.content)

        # Current session stays valid; the other session is invalidated.
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        self.assertEqual(other.get("/api/v1/auth/session/").status_code, 401)
        # Old password fails, new password works.
        fresh = APIClient()
        self.assertEqual(self.login(fresh, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 401)
        self.assertEqual(self.login(fresh, "amina@example.ac.tz", "New-Correct-Horse-77").status_code, 200)

    def test_password_change_rejects_wrong_current_password(self):
        self.assertEqual(self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        response = self.api_post(
            self.client,
            "/api/v1/auth/password/change/",
            {
                "current_password": "Wrong-Password-123",
                "new_password": "New-Correct-Horse-77",
                "new_password_confirm": "New-Correct-Horse-77",
            },
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("current_password", response.json()["error"]["details"]["fields"])

    def test_login_throttling_after_repeated_failures(self):
        for _ in range(settings.LOGIN_MAX_FAILURES):
            response = self.login(self.client, "amina@example.ac.tz", "Wrong-Password-1234")
            self.assertEqual(response.status_code, 401)
        throttled = self.login(self.client, "amina@example.ac.tz", "Wrong-Password-1234")
        self.assertEqual(throttled.status_code, 429, throttled.content)
        self.assertEqual(throttled.json()["error"]["code"], "RATE_LIMITED")
        self.assertIn("Retry-After", throttled.headers)
        # Even the correct password is refused during the lockout window.
        still_locked = self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9")
        self.assertEqual(still_locked.status_code, 429)
        self.assertTrue(LoginAttempt.objects.filter(outcome=LoginAttempt.Outcome.LOCKED).exists())

    def test_idle_session_expires(self):
        self.assertEqual(self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 200)
        with override_settings(SESSION_IDLE_TIMEOUT_SECONDS=1):
            session = self.client.session
            session["last_activity"] = (timezone.now() - timedelta(seconds=10)).isoformat()
            session["session_started_at"] = timezone.now().isoformat()
            session.save()
            self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)

    def test_absolute_session_expires(self):
        self.assertEqual(self.login(self.client, "amina@example.ac.tz", "Correct-Horse-Battery-9").status_code, 200)
        session = self.client.session
        session["session_started_at"] = (timezone.now() - timedelta(seconds=settings.SESSION_COOKIE_AGE + 10)).isoformat()
        session["last_activity"] = timezone.now().isoformat()
        session.save()
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)
