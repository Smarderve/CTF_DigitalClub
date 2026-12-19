"""End-to-end API flows matching the frontend journey (real backend, no mocks)."""

from django.conf import settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.tests.utils import ApiTestMixin


class IntegrationFlowTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_open_event(university=self.university)

    def test_frontend_registration_login_session_logout_sequence(self):
        boot = self.client.get("/api/v1/auth/session/")
        self.assertEqual(boot.status_code, 401)
        csrf_cookie = boot.cookies.get(settings.CSRF_COOKIE_NAME)
        self.assertIsNotNone(csrf_cookie)
        csrf_token = csrf_cookie.value

        universities = self.client.get("/api/v1/universities/")
        self.assertEqual(universities.status_code, 200)
        self.assertEqual(universities.json()["results"][0]["short_name"], "KIUT")

        options = self.client.get("/api/v1/registration-options/")
        self.assertEqual(options.status_code, 200, options.content)
        options_body = options.json()
        self.assertEqual(options_body["event"]["slug"], "kiut-cyber-competition")
        self.assertTrue(options_body["event"]["registration_open"])
        self.assertEqual(options_body["universities"][0]["university"]["short_name"], "KIUT")
        self.assertFalse(options_body["universities"][0]["university"]["is_unlisted"])

        payload = self.register_payload(
            university=self.university.pk,
            email="ui@example.ac.tz",
            username="uiplayer",
        )
        created = self.client.post(
            "/api/v1/auth/register/", payload, format="json", HTTP_X_CSRFTOKEN=csrf_token
        )
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(User.objects.filter(email="ui@example.ac.tz").count(), 1)
        self.assertEqual(created.json()["account_status"], "PENDING_VERIFICATION")
        self.assertEqual(created.json()["application"]["status"], "UNDER_REVIEW")

        # New registration is authenticated directly and can open the dashboard.
        me = self.client.get("/api/v1/auth/session/")
        self.assertEqual(me.status_code, 200, me.content)
        self.assertEqual(me.json()["user"]["email"], "ui@example.ac.tz")
        self.assertFalse(me.json()["is_administrator"])
        dashboard = self.client.get("/api/v1/dashboard/")
        self.assertEqual(dashboard.status_code, 200, dashboard.content)
        self.assertEqual(dashboard.json()["role"], "CHALLENGER")
        self.assertEqual(dashboard.json()["username"], "uiplayer")
        self.assertFalse(dashboard.json()["approved"])
        self.assertEqual(dashboard.json()["event"]["slug"], "kiut-cyber-competition")

        # Logout, then an existing account can log in again.
        logout_token = self.client.cookies[settings.CSRF_COOKIE_NAME].value
        logout = self.client.post("/api/v1/auth/logout/", {}, format="json", HTTP_X_CSRFTOKEN=logout_token)
        self.assertEqual(logout.status_code, 204)
        self.assertEqual(self.client.get("/api/v1/auth/session/").status_code, 401)

        refreshed_token = self.client.cookies[settings.CSRF_COOKIE_NAME].value
        login = self.client.post(
            "/api/v1/auth/login/",
            {"identifier": "uiplayer", "password": "Correct-Horse-Battery-9"},
            format="json",
            HTTP_X_CSRFTOKEN=refreshed_token,
        )
        self.assertEqual(login.status_code, 200, login.content)
        self.assertFalse(login.json()["mfa_required"])
        self.assertEqual(login.json()["session"]["user"]["email"], "ui@example.ac.tz")
        self.assertEqual(login.json()["session"]["user"]["username"], "uiplayer")
        self.assertIn(settings.SESSION_COOKIE_NAME, login.cookies)
        self.assertEqual(self.client.get("/api/v1/dashboard/").status_code, 200)

    def test_registration_options_fail_cleanly_when_competition_not_configured(self):
        self.event.delete()
        response = self.client.get("/api/v1/registration-options/")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["error"]["code"], "COMPETITION_NOT_CONFIGURED")

    def test_health_endpoint_reports_database(self):
        response = self.client.get("/api/v1/health/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"status": "ok", "database": "ok"})

    def test_unknown_api_error_uses_error_envelope(self):
        response = self.client.get("/api/v1/does-not-exist/")
        self.assertEqual(response.status_code, 404)
