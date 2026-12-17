from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.tests.utils import ApiTestMixin
from apps.events.models import Event
from apps.registrations.models import Registration


class UsernameAndLoginTests(ApiTestMixin, APITestCase):
    def setUp(self):
        self.client = APIClient()
        self.university = self.make_university()
        self.event = self.make_open_event(university=self.university)

    def test_login_accepts_username_and_email_and_persists_session(self):
        created = self.register(self.client, username="shadow", email="shadow@example.ac.tz")
        self.assertEqual(created.status_code, 201, created.content)

        for identifier in ("shadow", "SHADOW", "shadow@example.ac.tz", "Shadow@Example.ac.tz"):
            client = APIClient()
            response = self.login(client, identifier, "Correct-Horse-Battery-9")
            self.assertEqual(response.status_code, 200, response.content)
            self.assertEqual(response.json()["session"]["user"]["username"], "shadow")
            self.assertEqual(response.json()["session"]["user"]["display_name"], "shadow")
            self.assertEqual(client.get("/api/v1/auth/session/").status_code, 200)
            self.assertEqual(client.get("/api/v1/dashboard/").status_code, 200)

        # Wrong password and unknown identifier share a generic error.
        wrong = self.login(APIClient(), "shadow", "wrong-password-1")
        unknown = self.login(APIClient(), "nobody", "wrong-password-1")
        self.assertEqual(wrong.status_code, 401)
        self.assertEqual(unknown.status_code, 401)
        self.assertEqual(wrong.json()["error"]["message"], unknown.json()["error"]["message"])

    def test_logout_clears_username_session(self):
        self.assertEqual(
            self.register(self.client, username="shadow", email="shadow@example.ac.tz").status_code, 201
        )
        client = APIClient()
        self.assertEqual(self.login(client, "shadow", "Correct-Horse-Battery-9").status_code, 200)
        self.assertEqual(self.api_post(client, "/api/v1/auth/logout/").status_code, 204)
        self.assertEqual(client.get("/api/v1/dashboard/").status_code, 401)

    def test_duplicate_username_case_insensitive_rejected_with_available_suggestions(self):
        self.assertEqual(
            self.register(self.client, username="shadow", email="one@example.ac.tz").status_code, 201
        )
        duplicate = self.register(
            self.client,
            username="ShAdOw",
            email="two@example.ac.tz",
            registration_number="KIUT/2024/0002",
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.content)
        error = duplicate.json()["error"]
        self.assertEqual(error["code"], "USERNAME_TAKEN")
        self.assertEqual(error["message"], "Username is already taken.")
        suggestions = error["details"]["suggestions"]
        self.assertGreater(len(suggestions), 0)
        for suggestion in suggestions:
            check = self.client.get(f"/api/v1/auth/username-available/?username={suggestion}")
            self.assertEqual(check.status_code, 200)
            self.assertTrue(check.json()["available"], suggestion)
            self.assertNotEqual(suggestion.lower(), "shadow")

    def test_username_availability_endpoint_validates_rules_and_reserved_names(self):
        available = self.client.get("/api/v1/auth/username-available/?username=New_Player")
        self.assertEqual(available.status_code, 200)
        self.assertEqual(available.json()["username"], "new_player")
        self.assertTrue(available.json()["available"])
        self.assertEqual(available.json()["suggestions"], [])

        for username, expected in (
            ("ab", "at least 3"),
            ("bad name", "letters, numbers and underscores"),
            ("admin", "reserved"),
            ("fuckface", "inappropriate"),
        ):
            response = self.client.get(f"/api/v1/auth/username-available/?username={username}")
            self.assertEqual(response.status_code, 200)
            self.assertFalse(response.json()["available"], username)
            self.assertIn(expected, response.json()["message"].lower())

        taken = self.register(self.client, username="shadow", email="shadow@example.ac.tz")
        self.assertEqual(taken.status_code, 201)
        check = self.client.get("/api/v1/auth/username-available/?username=SHADOW")
        self.assertFalse(check.json()["available"])
        self.assertEqual(check.json()["message"], "Username is already taken.")
        self.assertGreater(len(check.json()["suggestions"]), 0)

    def test_database_rejects_case_insensitive_duplicate_even_without_service_check(self):
        User.objects.create_user(
            email="first@example.ac.tz",
            username="Shadow",
            password="abcdfghi",
            full_name="First User",
            account_category="GUEST",
        )
        with self.assertRaises(Exception):
            User.objects.create_user(
                email="second@example.ac.tz",
                username="shadow",
                password="abcdfghi",
                full_name="Second User",
                account_category="GUEST",
            )
