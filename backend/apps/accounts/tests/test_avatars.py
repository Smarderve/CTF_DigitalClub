import tempfile
import threading

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError, connections, transaction
from django.test import TransactionTestCase, override_settings

from apps.accounts import avatars
from apps.accounts.models import User
from apps.accounts.services import account_profile_payload, session_payload
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin


class AvatarCatalogTests(Phase2TestMixin, TransactionTestCase):
    def test_catalog_has_unique_ids_mixed_backgrounds_and_strong_contrast(self):
        variants = avatars.catalog_variants()
        ids = [item["id"] for item in variants]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertGreaterEqual(len(ids), 700)
        solids = [item for item in variants if item["background_type"] == "solid"]
        gradients = [item for item in variants if item["background_type"] == "gradient"]
        self.assertGreater(len(solids), 30)
        self.assertGreater(len(gradients), 500)
        self.assertGreaterEqual(len({item["gradient_direction"] for item in gradients}), 6)
        for item in variants:
            backgrounds = (
                (item["background_color"],)
                if item["background_type"] == "solid"
                else (item["gradient_from"], item["gradient_to"])
            )
            for background in backgrounds:
                self.assertIsNotNone(background)
                self.assertGreaterEqual(
                    avatars.contrast_ratio(item["silhouette_color"], background),
                    avatars.MIN_CONTRAST_RATIO,
                    item["id"],
                )
        self.assertEqual(avatars.variant_count(), len(ids))

    def test_backfill_assigns_distinct_variants_preserves_photos_and_is_idempotent(self):
        users = [
            User.objects.create_user(
                email=f"backfill-{index}@example.ac.tz",
                password="StrongPass!123",
                full_name=f"Backfill User {index}",
                account_category=User.AccountCategory.GUEST,
            )
            for index in range(5)
        ]
        original = {user.pk: user.avatar_variant for user in users}
        self.assertEqual(len(set(original.values())), 5)
        users[0].profile_photo = "private/profile_photos/keep.png"
        users[0].save(update_fields=["profile_photo"])

        User.objects.update(avatar_variant=None)
        first_run = avatars.backfill_avatar_variants(User)
        self.assertEqual(first_run, 5)
        assigned = list(User.objects.values_list("avatar_variant", flat=True))
        self.assertEqual(len(set(assigned)), 5)
        self.assertTrue(all(assigned))
        users[0].refresh_from_db()
        self.assertEqual(users[0].profile_photo.name, "private/profile_photos/keep.png")

        before = dict(User.objects.values_list("pk", "avatar_variant"))
        self.assertEqual(avatars.backfill_avatar_variants(User), 0)
        self.assertEqual(before, dict(User.objects.values_list("pk", "avatar_variant")))

    def test_exhausted_catalog_reports_instead_of_duplicating(self):
        from unittest.mock import patch

        first = User.objects.create_user(
            email="only-variant@example.ac.tz",
            password="StrongPass!123",
            full_name="Only Variant",
            account_category=User.AccountCategory.GUEST,
        )
        only_variant = avatars.variant_by_id(first.avatar_variant)
        with patch.object(avatars, "catalog_variants", return_value=(only_variant,)):
            with self.assertRaises(avatars.AvatarVariantExhausted):
                User.objects.create_user(
                    email="no-variant-left@example.ac.tz",
                    password="StrongPass!123",
                    full_name="No Variant Left",
                    account_category=User.AccountCategory.GUEST,
                )
        self.assertFalse(User.objects.filter(email="no-variant-left@example.ac.tz").exists())

    def test_database_rejects_duplicate_avatar_variant(self):
        first = User.objects.create_user(
            email="unique-one@example.ac.tz",
            password="StrongPass!123",
            full_name="Unique One",
            account_category=User.AccountCategory.GUEST,
        )
        User.objects.create_user(
            email="unique-two@example.ac.tz",
            password="StrongPass!123",
            full_name="Unique Two",
            account_category=User.AccountCategory.GUEST,
        )
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                User.objects.filter(pk=first.pk).update(avatar_variant=first.avatar_variant)
                second = User.objects.exclude(pk=first.pk).first()
                User.objects.filter(pk=second.pk).update(avatar_variant=first.avatar_variant)


class AvatarAssignmentTests(Phase2TestMixin, TransactionTestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state="ACTIVE", slug="avatar-event")

    def test_new_accounts_get_distinct_persistent_variants_across_payloads(self):
        users = [
            User.objects.create_user(
                email=f"avatar-{index}@example.ac.tz",
                password="StrongPass!123",
                full_name=f"Avatar User {index}",
                account_category=User.AccountCategory.GUEST,
            )
            for index in range(8)
        ]
        ids = [user.avatar_variant for user in users]
        self.assertTrue(all(ids))
        self.assertEqual(len(set(ids)), len(ids))

        for user in users:
            profile = account_profile_payload(user)
            session = session_payload(user)["user"]
            self.assertEqual(profile["avatar_variant"]["id"], user.avatar_variant)
            self.assertEqual(session["avatar_variant"]["id"], user.avatar_variant)
            self.assertIsNone(profile["avatar_url"])
            self.assertEqual(account_profile_payload(User.objects.get(pk=user.pk))["avatar_variant"]["id"], user.avatar_variant)

    def test_photo_upload_and_removal_keep_the_same_default_variant(self):
        user = self.make_participant(
            "photo-avatar@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/AVATAR-PHOTO",
        )
        original = user.avatar_variant
        media_dir = tempfile.mkdtemp(prefix="ctf-avatar-test-")
        with override_settings(MEDIA_ROOT=media_dir):
            client = self.participant_client(user)
            token = self.csrf_token(client)
            response = client.post(
                "/api/v1/auth/profile/photo/",
                {"photo": SimpleUploadedFile("avatar.png", b"\x89PNG\r\n\x1a\n" + b"\x00" * 120, content_type="image/png")},
                format="multipart",
                HTTP_X_CSRFTOKEN=token,
            )
            self.assertEqual(response.status_code, 200, response.content)
            self.assertIsNotNone(response.json()["avatar_url"])
            self.assertEqual(response.json()["avatar_variant"]["id"], original)
            response = client.delete(
                "/api/v1/auth/profile/photo/",
                HTTP_X_CSRFTOKEN=self.csrf_token(client),
            )
            self.assertEqual(response.status_code, 200, response.content)
            self.assertIsNone(response.json()["avatar_url"])
            self.assertEqual(response.json()["avatar_variant"]["id"], original)
        user.refresh_from_db()
        self.assertEqual(user.avatar_variant, original)

    def test_leaderboard_and_admin_payloads_use_the_saved_variant(self):
        participant = self.make_participant(
            "board-avatar@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/AVATAR-BOARD",
        )
        Registration.objects.create(
            event=self.event,
            user=participant,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/AVATAR-BOARD",
            registration_number_normalized="REG/AVATAR-BOARD",
        )
        from apps.accounts.roles import RoleName
        from apps.scoring import services as scoring_services

        rows = scoring_services.leaderboard(self.event)
        row = next(item for item in rows if item["username"] == participant.username)
        self.assertEqual(row["avatar_variant"]["id"], participant.avatar_variant)

        admin = self.make_admin(email="avatar-admin@example.ac.tz", role=RoleName.SUPER_ADMINISTRATOR)
        from apps.administration import services as admin_services

        admin_rows = admin_services.admin_users_payload(admin, {})["results"]
        admin_row = next(item for item in admin_rows if item["id"] == participant.pk)
        self.assertEqual(admin_row["avatar_variant"]["id"], participant.avatar_variant)


class ConcurrentAvatarAssignmentTests(TransactionTestCase):
    def test_simultaneous_account_creation_never_duplicates_variants(self):
        count = 6
        barrier = threading.Barrier(count)
        results: list[str | None] = []
        errors: list[str] = []
        lock = threading.Lock()

        def create(index: int):
            try:
                barrier.wait(timeout=10)
                user = User.objects.create_user(
                    email=f"race-avatar-{index}@example.ac.tz",
                    password="StrongPass!123",
                    full_name=f"Race Avatar {index}",
                    account_category=User.AccountCategory.GUEST,
                )
                outcome = user.avatar_variant
            except Exception as exc:  # pragma: no cover - surfaced in assertion below
                outcome = None
                with lock:
                    errors.append(f"{type(exc).__name__}: {exc}")
            finally:
                connections.close_all()
            with lock:
                results.append(outcome)

        threads = [threading.Thread(target=create, args=(index,)) for index in range(count)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
            self.assertFalse(thread.is_alive(), "Concurrent avatar thread did not finish.")

        self.assertEqual(errors, [])
        self.assertEqual(len(results), count)
        self.assertTrue(all(results))
        self.assertEqual(len(set(results)), count)
        stored = list(User.objects.filter(email__startswith="race-avatar-").values_list("avatar_variant", flat=True))
        self.assertEqual(len(stored), count)
        self.assertEqual(len(set(stored)), count)
