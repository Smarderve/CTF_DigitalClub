from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.registrations import registration_flow
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring import services as scoring_services


def make_registration(event, university, user, *, audience="COMPETITOR", status="APPROVED"):
    return Registration.objects.create(
        event=event,
        user=user,
        university=university,
        audience=audience,
        status=status,
        registration_number="",
        registration_number_normalized="",
    )


@override_settings(DEVELOPMENT_MODE=True, DJANGO_SECURE_COOKIES=False)
class ParticipantDiscoveryTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="kiut-cyber-competition")
        self.a = self.make_participant(
            "amina@example.ac.tz", university=self.kiut, registration_number="REG/A"
        )
        self.a.username = "amina_hassan"
        self.a.first_name = "Amina"
        self.a.last_name = "Hassan"
        self.a.full_name = "Amina Hassan"
        self.a.save()
        self.b = self.make_participant(
            "badru@example.ac.tz", university=self.kiut, registration_number="REG/B"
        )
        self.b.username = "badru_juma"
        self.b.first_name = "Badru"
        self.b.last_name = "Juma"
        self.b.full_name = "Badru Juma"
        self.b.save()
        self.guest = self.make_participant(
            "visitor@example.ac.tz",
            category="GUEST",
            university=self.kiut,
            registration_number="",
        )
        self.guest.username = "visitor_one"
        self.guest.full_name = "Visitor One"
        self.guest.save()
        make_registration(self.event, self.kiut, self.a)
        make_registration(self.event, self.kiut, self.b)
        make_registration(self.event, self.kiut, self.guest, audience="GUEST")

    def test_accounts_can_find_each_other_by_username_and_name(self):
        client_a = self.participant_client(self.a)

        for term in ("badru_juma", "BADRU_JUMA", "badru", "Badru Juma", "Badru", "Juma"):
            response = client_a.get("/api/v1/auth/participants/search/", {"q": term})
            self.assertEqual(response.status_code, 200, response.content)
            usernames = [row["username"] for row in response.json()["results"]]
            self.assertIn("badru_juma", usernames, term)

        row = next(
            row
            for row in client_a.get("/api/v1/auth/participants/search/", {"q": "badru"}).json()["results"]
            if row["username"] == "badru_juma"
        )
        self.assertEqual(row["full_name"], "Badru Juma")
        self.assertEqual(row["university"]["short_name"], "KIUT")
        self.assertEqual(row["participation_category"], "Competitor")
        for private_field in ("email", "phone_number", "registration_number", "password", "mfa_secret_encrypted"):
            self.assertNotIn(private_field, row)

        # The exact profile opens and exposes only public fields.
        profile = client_a.get("/api/v1/auth/participants/badru_juma/")
        self.assertEqual(profile.status_code, 200, profile.content)
        profile_body = profile.json()
        self.assertEqual(profile_body["username"], "badru_juma")
        self.assertEqual(profile_body["full_name"], "Badru Juma")
        self.assertEqual(profile_body["standing"]["points"], 0)
        self.assertEqual(profile_body["standing"]["solves"], 0)
        for private_field in ("email", "phone_number", "registration_number", "password", "mfa_secret_encrypted"):
            self.assertNotIn(private_field, profile_body)

        # The second account can find the first account.
        client_b = self.participant_client(self.b)
        response = client_b.get("/api/v1/auth/participants/search/", {"q": "amina"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["results"][0]["username"], "amina_hassan")
        self.assertEqual(client_b.get("/api/v1/auth/participants/amina_hassan/").status_code, 200)

        # Search query with an @ prefix also works.
        response = client_b.get("/api/v1/auth/participants/search/", {"q": "@amina_hassan"})
        self.assertIn("amina_hassan", [row["username"] for row in response.json()["results"]])

        # University text alone no longer matches unrelated accounts.
        for term in ("KIUT", "Kampala", "Tanzania"):
            response = client_a.get("/api/v1/auth/participants/search/", {"q": term})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.json()["results"], [], term)

    def test_short_search_matches_only_genuine_fields_and_ranks_exact_prefix_substring(self):
        exact = self.make_participant("exact@example.ac.tz", university=self.kiut, registration_number="REG/X")
        exact.username = "te"
        exact.full_name = "Exact Match"
        exact.save()
        prefix = self.make_participant("prefix@example.ac.tz", university=self.kiut, registration_number="REG/P")
        prefix.username = "terence"
        prefix.full_name = "Terence Prefix"
        prefix.save()
        substring = self.make_participant("sub@example.ac.tz", university=self.kiut, registration_number="REG/S")
        substring.username = "the_te_inside"
        substring.full_name = "Substring Match"
        substring.save()
        make_registration(self.event, self.kiut, exact)
        make_registration(self.event, self.kiut, prefix)
        make_registration(self.event, self.kiut, substring)
        client = self.participant_client(self.a)

        response = client.get("/api/v1/auth/participants/search/", {"q": "  TE  "})
        self.assertEqual(response.status_code, 200, response.content)
        usernames = [row["username"] for row in response.json()["results"]]
        self.assertEqual(usernames[:3], ["te", "terence", "the_te_inside"])
        self.assertNotIn("amina_hassan", usernames)
        self.assertNotIn("badru_juma", usernames)

        one_char = client.get("/api/v1/auth/participants/search/", {"q": "t"})
        self.assertEqual(one_char.status_code, 200)
        self.assertEqual(one_char.json()["results"], [])

    def test_development_mode_makes_unapproved_and_unverified_accounts_discoverable(self):
        pending = User.objects.create_user(
            email="pending@example.ac.tz",
            username="pending_badru",
            password="Correct-Horse-Battery-9",
            first_name="Pending",
            last_name="Badru",
            full_name="Pending Badru",
            account_category=User.AccountCategory.COMPETITOR,
            account_status=User.AccountStatus.PENDING_VERIFICATION,
            university=self.kiut,
            registration_number="REG/PENDING",
            consent_accepted=True,
            is_active=True,
        )
        make_registration(self.event, self.kiut, pending, status=RegistrationStatus.UNDER_REVIEW)
        client_a = self.participant_client(self.a)
        response = client_a.get("/api/v1/auth/participants/search/", {"q": "pending_badru"})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["results"][0]["username"], "pending_badru")
        self.assertEqual(client_a.get("/api/v1/auth/participants/pending_badru/").status_code, 200)


@override_settings(DEVELOPMENT_MODE=True, DJANGO_SECURE_COOKIES=False)
class LeaderboardPopulationTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="kiut-cyber-competition")
        self.allocate(self.event, self.kiut, competitor_limit=10, guest_limit=10)
        self.event.first_blood_bonus_points = 25
        self.event.save(update_fields=["first_blood_bonus_points"])
        self.a = self.make_participant(
            "amina@example.ac.tz", university=self.kiut, registration_number="REG/A"
        )
        self.a.username = "amina_hassan"
        self.a.first_name = "Amina"
        self.a.last_name = "Hassan"
        self.a.full_name = "Amina Hassan"
        self.a.save()
        self.b = self.make_participant(
            "badru@example.ac.tz", university=self.kiut, registration_number="REG/B"
        )
        self.b.username = "badru_juma"
        self.b.first_name = "Badru"
        self.b.last_name = "Juma"
        self.b.full_name = "Badru Juma"
        self.b.save()
        self.guest = self.make_participant(
            "visitor@example.ac.tz",
            category="GUEST",
            university=self.kiut,
            registration_number="",
        )
        self.guest.username = "visitor_one"
        self.guest.save()
        make_registration(self.event, self.kiut, self.a)
        make_registration(self.event, self.kiut, self.b)
        make_registration(self.event, self.kiut, self.guest, audience="GUEST")

    def test_zero_score_competitors_are_listed_before_start_and_guests_are_excluded(self):
        self.assertIsNotNone(self.event.starts_at)
        self.assertGreater(self.event.starts_at, self.event.created_at)
        client_a = self.participant_client(self.a)
        response = client_a.get("/api/v1/competition/leaderboard/")
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        rows = body["leaderboard"]["results"]
        by_username = {row["username"]: row for row in rows}
        self.assertIn("amina_hassan", by_username)
        self.assertIn("badru_juma", by_username)
        self.assertNotIn("visitor_one", by_username)
        for username in ("amina_hassan", "badru_juma"):
            self.assertEqual(by_username[username]["points"], 0)
            self.assertEqual(by_username[username]["solves"], 0)
            self.assertTrue(by_username[username]["full_name"])
            self.assertIn("rank", by_username[username])
            self.assertIn("avatar_url", by_username[username])
            self.assertEqual(by_username[username]["university"]["short_name"], "KIUT")
        self.assertEqual(body["leaderboard"]["count"], 2)
        self.assertEqual(body["my_standing"]["username"], "amina_hassan")
        self.assertFalse(body["frozen"])
        self.assertGreater(body["competition_status"], "")

    def test_new_competitor_registration_appears_immediately_with_zero_defaults(self):
        with override_settings(CONFIGURED_COMPETITION_SLUG="kiut-cyber-competition"):
            registration = registration_flow.register_account_and_application(
                first_name="New",
                last_name="Solver",
                username="new_solver",
                email="new_solver@example.ac.tz",
                phone_number="+255712345678",
                password="Correct-Horse-Battery-9",
                university=self.kiut.pk,
                audience="COMPETITOR",
                consent=True,
            )
        self.assertEqual(registration.status, RegistrationStatus.APPROVED)
        rows = scoring_services.leaderboard(self.event, public=True)
        row = next(item for item in rows if item["username"] == "new_solver")
        self.assertEqual(row["full_name"], "New Solver")
        self.assertEqual(row["points"], 0)
        self.assertEqual(row["solves"], 0)

    def test_solves_first_blood_and_duplicates_update_scores_and_ranking(self):
        call_command("seed_challenges", "--event", self.event.slug, verbosity=0)
        challenge = Challenge.objects.get(event=self.event, slug="layers-of-welcome")
        client_a = self.participant_client(self.a)
        client_b = self.participant_client(self.b)

        initial = scoring_services.leaderboard(self.event, public=True)
        self.assertEqual({row["username"] for row in initial}, {"amina_hassan", "badru_juma"})

        started_a = self.api_post(client_a, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
        self.assertEqual(started_a.status_code, 200, started_a.content)
        first = self.api_post(
            client_a,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "FLAG{ROT13_IS_NOT_ENCRYPTION}"},
        )
        self.assertEqual(first.status_code, 200, first.content)
        first_body = first.json()
        self.assertTrue(first_body["correct"])
        self.assertTrue(first_body["first_blood"])
        self.assertEqual(first_body["first_blood_bonus"], 25)
        self.assertEqual(first_body["points_awarded"], 125)

        duplicate = self.api_post(
            client_a,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "FLAG{ROT13_IS_NOT_ENCRYPTION}"},
        )
        self.assertEqual(duplicate.status_code, 409, duplicate.content)
        self.assertEqual(duplicate.json()["error"]["code"], "CHALLENGE_ALREADY_SOLVED")

        rows = {row["username"]: row for row in scoring_services.leaderboard(self.event, public=True)}
        self.assertEqual(rows["amina_hassan"]["points"], 125)
        self.assertEqual(rows["amina_hassan"]["solves"], 1)
        self.assertEqual(rows["amina_hassan"]["rank"], 1)
        self.assertEqual(rows["badru_juma"]["points"], 0)
        self.assertEqual(rows["badru_juma"]["solves"], 0)
        self.assertEqual(rows["badru_juma"]["rank"], 2)
        self.assertEqual(rows["amina_hassan"]["first_bloods"], 1)

        started_b = self.api_post(client_b, f"/api/v1/competition/challenges/{challenge.pk}/start/", {})
        self.assertEqual(started_b.status_code, 200, started_b.content)
        second = self.api_post(
            client_b,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge.pk, "flag": "FLAG{ROT13_IS_NOT_ENCRYPTION}"},
        )
        self.assertEqual(second.status_code, 200, second.content)
        second_body = second.json()
        self.assertTrue(second_body["correct"])
        self.assertFalse(second_body["first_blood"])
        self.assertEqual(second_body["points_awarded"], 100)

        rows = scoring_services.leaderboard(self.event, public=True)
        self.assertEqual([row["username"] for row in rows], ["amina_hassan", "badru_juma"])
        self.assertEqual([row["points"] for row in rows], [125, 100])
        self.assertEqual([row["solves"] for row in rows], [1, 1])

        # Equal scores use the same deterministic tie-break on repeated reads.
        ordered_once = [row["username"] for row in scoring_services.leaderboard(self.event, public=True)]
        ordered_twice = [row["username"] for row in scoring_services.leaderboard(self.event, public=True)]
        self.assertEqual(ordered_once, ordered_twice)


@override_settings(DEVELOPMENT_MODE=False, DJANGO_SECURE_COOKIES=False)
class ProductionLeaderboardPopulationTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="kiut-cyber-competition")
        self.allocate(self.event, self.kiut, competitor_limit=10, guest_limit=10)
        self.approved = self.make_participant(
            "approved@example.ac.tz", university=self.kiut, registration_number="REG/A"
        )
        self.approved.username = "approved_player"
        self.approved.full_name = "Approved Player"
        self.approved.save()
        self.pending = self.make_participant(
            "pendinglb@example.ac.tz", university=self.kiut, registration_number="REG/P"
        )
        self.pending.username = "pending_solver"
        self.pending.full_name = "Pending Solver"
        self.pending.save()
        self.rejected = self.make_participant(
            "rejected@example.ac.tz", university=self.kiut, registration_number="REG/R"
        )
        self.rejected.username = "rejected_player"
        self.rejected.full_name = "Rejected Player"
        self.rejected.save()
        make_registration(self.event, self.kiut, self.approved)
        make_registration(self.event, self.kiut, self.pending, status=RegistrationStatus.UNDER_REVIEW)
        make_registration(self.event, self.kiut, self.rejected, status=RegistrationStatus.REJECTED)

    def test_zero_point_and_pending_competitors_remain_visible_without_approval(self):
        client = self.participant_client(self.pending)
        response = client.get("/api/v1/competition/leaderboard/")
        self.assertEqual(response.status_code, 200, response.content)
        rows = response.json()["leaderboard"]["results"]
        by_username = {row["username"]: row for row in rows}
        self.assertIn("approved_player", by_username)
        self.assertIn("pending_solver", by_username)
        self.assertNotIn("rejected_player", by_username)
        for username in ("approved_player", "pending_solver"):
            self.assertEqual(by_username[username]["points"], 0)
            self.assertEqual(by_username[username]["solves"], 0)
        self.assertIsNotNone(response.json()["my_standing"])
