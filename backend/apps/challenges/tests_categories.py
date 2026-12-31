import importlib

from django.db import IntegrityError, transaction
from django.test import override_settings
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import PermissionGrant
from apps.accounts.roles import RoleName
from apps.challenges.categories import (
    CATEGORY_DEFINITIONS,
    CATEGORY_NAMES,
    CATEGORY_SLUGS,
    ensure_official_categories,
)
from apps.challenges.models import Challenge, ChallengeCategory
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin


@override_settings(DJANGO_SECURE_COOKIES=False)
class ChallengeCategoryTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="category-event")
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.root = self.make_admin("categories.root@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR, mfa_enabled=True)
        PermissionGrant.objects.create(user=self.root, permission_code="challenge.flag", reason="test setup")
        self.root.clear_permission_cache()
        self.admin = self.admin_client(self.root)
        self.player = self.make_participant(
            "categories.player@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/CAT/001",
        )
        self.player.username = "categoryplayer"
        self.player.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=self.player,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/CAT/001",
            registration_number_normalized="REG/CAT/001",
        )
        self.player_client = self.participant_client(self.player)

    def create_challenge(self, *, title, category, difficulty="EASY", points=100, publish=True):
        response = self.api_post(
            self.admin,
            "/api/v1/admin/challenges/",
            {
                "event_id": self.event.pk,
                "title": title,
                "description": f"Description for {title}",
                "category": category,
                "difficulty": difficulty,
                "points_mode": "FIXED",
                "fixed_points": points,
                "initial_points": 500,
                "minimum_points": 100,
                "decay_span": 10,
            },
        )
        self.assertEqual(response.status_code, 201, response.content)
        challenge_id = response.json()["id"]
        flag_response = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/flag/",
            {"flag": f"flag{{{title.lower().replace(' ', '_')}}}", "reason": "test setup"},
        )
        self.assertEqual(flag_response.status_code, 200, flag_response.content)
        if publish:
            published = self.admin.patch(
                f"/api/v1/admin/challenges/{challenge_id}/",
                {"state": "PUBLISHED"},
                format="json",
                HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
            )
            self.assertEqual(published.status_code, 200, published.content)
        return challenge_id

    def test_eight_official_categories_exist_with_unique_slugs_and_names(self):
        categories = ensure_official_categories(self.event)
        self.assertEqual([item.slug for item in categories], CATEGORY_SLUGS)
        self.assertEqual([item.name for item in categories], CATEGORY_NAMES)
        self.assertEqual(len({item.slug for item in categories}), 8)
        self.assertEqual(len({item.name for item in categories}), 8)
        self.assertEqual([item["name"] for item in CATEGORY_DEFINITIONS], CATEGORY_NAMES)

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                ChallengeCategory.objects.create(event=self.event, slug="web", name="Duplicate Slug")
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                ChallengeCategory.objects.create(event=self.event, slug="web-two", name="Web")

        admin_categories = self.admin.get("/api/v1/admin/challenge-categories/")
        self.assertEqual(admin_categories.status_code, 200)
        rows = admin_categories.json()["results"]
        self.assertEqual([row["slug"] for row in rows], CATEGORY_SLUGS)
        self.assertEqual([row["name"] for row in rows], CATEGORY_NAMES)

        self.assertEqual(self.player_client.get("/api/v1/admin/challenge-categories/").status_code, 403)
        denied = self.api_post(
            self.player_client,
            "/api/v1/admin/challenges/",
            {"event_id": self.event.pk, "title": "Denied", "description": "Denied", "category": "web"},
        )
        self.assertEqual(denied.status_code, 403)

    def test_validation_updates_filtering_search_pagination_and_statistics(self):
        web_alpha = self.create_challenge(title="Web Alpha", category="web", points=100)
        web_beta = self.create_challenge(title="Web Beta", category="web", difficulty="MEDIUM", points=220)
        crypto_gamma = self.create_challenge(title="Crypto Gamma", category="crypto", points=120)

        invalid = self.api_post(
            self.admin,
            "/api/v1/admin/challenges/",
            {
                "event_id": self.event.pk,
                "title": "Invalid Category",
                "description": "Invalid category test",
                "category": "misc",
            },
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertIn("category", invalid.json()["error"]["details"]["fields"])

        created_by_name = self.create_challenge(title="Crypto Named", category="Crypto", publish=False)
        self.assertEqual(Challenge.objects.get(pk=created_by_name).category.slug, "crypto")

        title_only = self.admin.patch(
            f"/api/v1/admin/challenges/{web_alpha}/",
            {"title": "Web Alpha Edited"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )
        self.assertEqual(title_only.status_code, 200, title_only.content)
        self.assertEqual(title_only.json()["category_slug"], "web")

        bad_update = self.admin.patch(
            f"/api/v1/admin/challenges/{web_alpha}/",
            {"category": "not-a-category"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )
        self.assertEqual(bad_update.status_code, 400)
        self.assertEqual(Challenge.objects.get(pk=web_alpha).category.slug, "web")

        moved = self.admin.patch(
            f"/api/v1/admin/challenges/{crypto_gamma}/",
            {"category": "pwn"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )
        self.assertEqual(moved.status_code, 200, moved.content)
        self.assertEqual(moved.json()["category"], "Pwn")
        self.assertEqual(moved.json()["category_slug"], "pwn")

        listing = self.player_client.get("/api/v1/competition/challenges/?category=web")
        self.assertEqual(listing.status_code, 200, listing.content)
        body = listing.json()
        self.assertEqual(body["total"], 2)
        self.assertEqual({item["id"] for item in body["challenges"]}, {web_alpha, web_beta})
        self.assertTrue(all(item["category"] == "Web" and item["category_slug"] == "web" for item in body["challenges"]))

        combined = self.player_client.get("/api/v1/competition/challenges/?category=web&search=Alpha")
        self.assertEqual(combined.status_code, 200, combined.content)
        self.assertEqual([item["id"] for item in combined.json()["challenges"]], [web_alpha])

        combined_difficulty = self.player_client.get(
            "/api/v1/competition/challenges/?category=web&difficulty=EASY&status=UNSOLVED&sort=POINTS_DESC&page_size=1&page=1"
        )
        self.assertEqual(combined_difficulty.status_code, 200, combined_difficulty.content)
        page_body = combined_difficulty.json()
        self.assertEqual(page_body["count"], 1)
        self.assertEqual(page_body["pages"], 1)
        self.assertEqual(page_body["page"], 1)
        self.assertEqual(page_body["page_size"], 1)
        self.assertEqual(page_body["summary"]["total"], 1)
        self.assertEqual(len(page_body["challenges"]), 1)

        second_page = self.player_client.get(
            "/api/v1/competition/challenges/?category=web&sort=POINTS_ASC&page_size=1&page=2"
        )
        self.assertEqual(second_page.status_code, 200, second_page.content)
        self.assertEqual(second_page.json()["page"], 2)
        self.assertEqual([item["id"] for item in second_page.json()["challenges"]], [web_beta])

        invalid_filter = self.player_client.get("/api/v1/competition/challenges/?category=legacy")
        self.assertEqual(invalid_filter.status_code, 400)
        invalid_status = self.player_client.get("/api/v1/competition/challenges/?status=maybe")
        self.assertEqual(invalid_status.status_code, 400)

        categories = self.player_client.get("/api/v1/competition/challenge-categories/")
        self.assertEqual(categories.status_code, 200, categories.content)
        rows = categories.json()["results"]
        self.assertEqual([row["name"] for row in rows], CATEGORY_NAMES)
        self.assertEqual([row["slug"] for row in rows], CATEGORY_SLUGS)
        by_slug = {row["slug"]: row for row in rows}
        self.assertEqual(by_slug["web"]["challenge_count"], 2)
        self.assertEqual(by_slug["pwn"]["challenge_count"], 1)
        self.assertEqual(by_slug["quantum"]["challenge_count"], 0)

    def test_guest_responses_stay_restricted_and_do_not_expose_protected_fields(self):
        challenge_id = self.create_challenge(title="Protected Web", category="web")
        self.assertEqual(self.player_client.get(f"/api/v1/competition/challenges/{challenge_id}/").status_code, 200)
        guest = APIClient()
        metadata = guest.get(f"/api/v1/events/{self.event.slug}/challenges/")
        self.assertEqual(metadata.status_code, 200, metadata.content)
        rows = metadata.json()["results"]
        self.assertEqual(rows[0]["category"], "Web")
        self.assertEqual(rows[0]["category_slug"], "web")
        self.assertEqual(set(rows[0]), {"id", "title", "category", "category_slug", "difficulty"})
        self.assertEqual(guest.get("/api/v1/competition/challenges/").status_code, 401)
        self.assertEqual(self.player_client.get("/api/v1/competition/challenges/").status_code, 200)

    def test_migration_mapping_is_conservative_for_ambiguous_legacy_categories(self):
        migration = importlib.import_module("apps.challenges.migrations.0007_challengecategory_and_category_fk")
        self.assertEqual(migration._target_official_slug("Web Exploitation", "source-review"), "web")
        self.assertEqual(migration._target_official_slug("Cryptography", "base64-warm-up"), "crypto")
        self.assertEqual(migration._target_official_slug("Reverse Engineering", "math-check"), "reversing")
        self.assertEqual(migration._target_official_slug("Binary Exploitation (Pwn)", "stack-smash-warmup"), "pwn")
        self.assertEqual(migration._target_official_slug("Steganography", "low-bit-lantern"), "forensic")
        self.assertEqual(migration._target_official_slug("Miscellaneous", "layers-of-welcome"), "crypto")
        self.assertEqual(migration._target_official_slug("Miscellaneous", "qr-recovery"), "forensic")
        self.assertEqual(migration._target_official_slug("Blockchain Security", "smart-contract-vault"), "blockchain")
        self.assertEqual(migration._target_official_slug("Mobile Security", "android-backup-leak"), "forensic")
        self.assertEqual(migration._target_official_slug("Cloud Security", "open-bucket-brief"), "web")
        self.assertIsNone(migration._target_official_slug("Mobile Security", "unknown-mobile-challenge"))
        self.assertIsNone(migration._target_official_slug("Miscellaneous", "custom-unknown"))
