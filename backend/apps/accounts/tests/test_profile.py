import tempfile

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin


PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 120
JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"\x00" * 120


@override_settings(DJANGO_SECURE_COOKIES=False)
class ProfileAndParticipantLookupTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.media_dir = tempfile.mkdtemp(prefix="ctf-test-media-")
        self.override = override_settings(MEDIA_ROOT=self.media_dir, DJANGO_SECURE_COOKIES=False)
        self.override.enable()
        self.addCleanup(self.override.disable)
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="profile-event")
        self.user = self.make_participant(
            "profileuser@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/PROFILE",
        )
        self.user.username = "profileuser"
        self.user.first_name = "Profile"
        self.user.last_name = "User"
        self.user.full_name = "Profile User"
        self.user.gender = User.Gender.RATHER_NOT_SAY
        self.user.save()
        self.registration = Registration.objects.create(
            event=self.event,
            user=self.user,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/PROFILE",
            registration_number_normalized="REG/PROFILE",
        )
        self.other = self.make_participant(
            "otheruser@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/OTHER",
        )
        self.other.username = "otheruser"
        self.other.full_name = "Other Person"
        self.other.save()
        Registration.objects.create(
            event=self.event,
            user=self.other,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number="REG/OTHER",
            registration_number_normalized="REG/OTHER",
        )
        self.client = self.participant_client(self.user)

    def upload_photo(self, content=PNG_BYTES, name="avatar.png"):
        token = self.csrf_token(self.client)
        upload = SimpleUploadedFile(name, content, content_type="image/png")
        return self.client.post(
            "/api/v1/auth/profile/photo/",
            {"photo": upload},
            format="multipart",
            HTTP_X_CSRFTOKEN=token,
        )

    def test_profile_update_validates_unique_fields_gender_and_phone(self):
        response = self.client.get("/api/v1/auth/profile/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["gender"], "RATHER_NOT_SAY")
        self.assertIsNone(response.json()["avatar_url"])

        token = self.csrf_token(self.client)
        updated = self.client.patch(
            "/api/v1/auth/profile/",
            {
                "first_name": "  New  ",
                "last_name": " Name ",
                "username": "new_handle",
                "email": "new@example.ac.tz",
                "current_password": "Correct-Horse-Battery-9",
                "phone_number": "+255 712 345 678",
                "gender": "FEMALE",
            },
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        body = updated.json()
        self.assertEqual(body["full_name"], "New Name")
        self.assertEqual(body["username"], "new_handle")
        self.assertEqual(body["email"], "profileuser@example.ac.tz")
        self.assertEqual(body["pending_email"], "new@example.ac.tz")
        self.assertTrue(body["email_verified"])
        self.assertEqual(body["phone_number"], "+255712345678")
        self.assertEqual(body["gender"], "FEMALE")
        self.assertEqual(body["gender_label"], "Female")

        # Another account cannot take a username or email that is already used.
        taken_username = self.client.patch(
            "/api/v1/auth/profile/",
            {"username": "otheruser"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(taken_username.status_code, 400)
        self.assertIn("username", taken_username.json()["error"]["details"]["fields"])
        taken_email = self.client.patch(
            "/api/v1/auth/profile/",
            {"email": "otheruser@example.ac.tz"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(taken_email.status_code, 400)
        self.assertIn("email", taken_email.json()["error"]["details"]["fields"])

        bad_phone = self.client.patch(
            "/api/v1/auth/profile/",
            {"phone_number": "not-a-phone"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(bad_phone.status_code, 400)
        self.assertIn("phone_number", bad_phone.json()["error"]["details"]["fields"])

        availability = self.client.get("/api/v1/auth/profile/username-available/?username=otheruser")
        self.assertEqual(availability.status_code, 200)
        self.assertFalse(availability.json()["available"])
        self.assertTrue(availability.json()["suggestions"])

    def test_profile_photo_upload_magic_size_avatar_and_removal(self):
        too_big = self.upload_photo(b"\x89PNG\r\n\x1a\n" + b"0" * (2 * 1024 * 1024), "big.png")
        self.assertEqual(too_big.status_code, 400)
        wrong_type = self.upload_photo(b"<svg></svg>", "avatar.svg")
        self.assertEqual(wrong_type.status_code, 400)

        uploaded = self.upload_photo(PNG_BYTES, "avatar.png")
        self.assertEqual(uploaded.status_code, 200, uploaded.content)
        avatar_url = uploaded.json()["avatar_url"]
        self.assertIn(f"/auth/avatar/{self.user.pk}/?v=", avatar_url)
        session = self.client.get("/api/v1/auth/session/")
        self.assertEqual(session.json()["user"]["avatar_url"], avatar_url)

        own_avatar = self.client.get(avatar_url)
        self.assertEqual(own_avatar.status_code, 200)
        body = b"".join(own_avatar.streaming_content) if own_avatar.streaming else own_avatar.content
        self.assertEqual(body, PNG_BYTES)

        other_client = self.participant_client(self.other)
        self.assertEqual(other_client.get(avatar_url).status_code, 200)
        # Opting out hides the avatar from other accounts but not from the owner.
        self.other.public_listing_opt_out = True
        self.other.save(update_fields=["public_listing_opt_out"])
        self.assertEqual(self.client.get(f"/api/v1/auth/avatar/{self.other.pk}/").status_code, 404)

        replacement = self.upload_photo(JPEG_BYTES, "avatar.jpg")
        self.assertEqual(replacement.status_code, 200)
        self.assertIsNotNone(replacement.json()["avatar_url"])
        removed = self.client.delete(
            "/api/v1/auth/profile/photo/", HTTP_X_CSRFTOKEN=self.csrf_token(self.client)
        )
        self.assertEqual(removed.status_code, 200, removed.content)
        self.assertIsNone(removed.json()["avatar_url"])
        self.assertEqual(self.client.get(avatar_url).status_code, 404)

    def test_profile_university_is_immutable_after_registration(self):
        from apps.universities.models import University

        udsm = self.make_university("UDSM", "University of Dar es Salaam")
        response = self.client.patch(
            "/api/v1/auth/profile/",
            {"university": udsm.pk, "other_university": ""},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(response.status_code, 400, response.content)
        self.assertIn("university", response.json()["error"]["details"]["fields"])

        # The same value and Other attempts are also rejected; no lookup is created.
        same_value = self.client.patch(
            "/api/v1/auth/profile/",
            {"university": self.kiut.pk, "other_university": ""},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(same_value.status_code, 400)
        other = self.client.patch(
            "/api/v1/auth/profile/",
            {"university": None, "other_university": "Arusha Technical College"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(other.status_code, 400)
        self.assertFalse(University.objects.filter(name="Arusha Technical College").exists())

        self.user.refresh_from_db()
        self.registration.refresh_from_db()
        self.assertEqual(self.user.university_id, self.kiut.pk)
        self.assertEqual(self.registration.university_id, self.kiut.pk)
        reloaded = self.client.get("/api/v1/auth/profile/").json()
        self.assertEqual(reloaded["university"]["short_name"], "KIUT")

    def test_guest_university_is_also_immutable(self):
        guest = self.make_participant(
            "guest@example.ac.tz", category="GUEST", university=self.kiut
        )
        guest_client = self.participant_client(guest)
        udsm = self.make_university("UDSM", "University of Dar es Salaam")
        response = guest_client.patch(
            "/api/v1/auth/profile/",
            {"university": udsm.pk},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(guest_client),
        )
        self.assertEqual(response.status_code, 400, response.content)
        guest.refresh_from_db()
        self.assertEqual(guest.university_id, self.kiut.pk)

    def test_delete_account_requires_confirmation_password_and_ignores_other_users(self):
        token = self.csrf_token(self.client)
        wrong_password = self.client.post(
            "/api/v1/auth/account/delete/",
            {"current_password": "Wrong-Password-123", "confirm": True},
            format="json",
            HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(wrong_password.status_code, 400)
        self.assertIn("current_password", wrong_password.json()["error"]["details"]["fields"])
        self.user.refresh_from_db()
        self.assertTrue(self.user.is_active)

        no_confirm = self.client.post(
            "/api/v1/auth/account/delete/",
            {"current_password": "Correct-Horse-Battery-9", "confirm": False},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(no_confirm.status_code, 400)
        self.assertIn("confirm", no_confirm.json()["error"]["details"]["fields"])

        # Ordinary users have no target parameter, and unknown fields are rejected.
        target_other = self.client.post(
            "/api/v1/auth/account/delete/",
            {
                "current_password": "Correct-Horse-Battery-9",
                "confirm": True,
                "user_id": self.other.pk,
            },
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(target_other.status_code, 400)
        self.other.refresh_from_db()
        self.assertTrue(self.other.is_active)
        self.assertFalse(self.other.is_anonymized)
        self.assertEqual(self.client.get("/api/v1/auth/profile/").status_code, 200)

    def test_delete_account_anonymizes_user_preserves_records_and_revokes_session(self):
        from apps.audit.models import AuditLog

        other_client = self.participant_client(self.other)
        response = self.client.post(
            "/api/v1/auth/account/delete/",
            {"current_password": "Correct-Horse-Battery-9", "confirm": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.client),
        )
        self.assertEqual(response.status_code, 204, response.content)

        self.assertIn(self.client.get("/api/v1/auth/profile/").status_code, (401, 403))
        self.assertIn(self.client.get("/api/v1/auth/session/").status_code, (401, 403))
        relogin = APIClient()
        self.assertNotEqual(
            self.login(relogin, "profileuser@example.ac.tz", "Correct-Horse-Battery-9").status_code,
            200,
        )

        self.user.refresh_from_db()
        self.assertTrue(self.user.is_anonymized)
        self.assertFalse(self.user.is_active)
        self.assertEqual(self.user.account_status, User.AccountStatus.DEACTIVATED)
        self.assertFalse(self.user.check_password("Correct-Horse-Battery-9"))
        self.assertEqual(self.user.email, f"anonymized-{self.user.pk}@invalid.local")
        self.assertNotEqual(self.user.username, "profileuser")
        self.assertEqual(self.user.first_name, "")
        self.assertEqual(self.user.last_name, "")
        self.assertEqual(self.user.full_name, "Deleted account")
        self.assertEqual(self.user.phone_number, "")
        self.assertIsNone(self.user.university_id)
        self.assertEqual(self.user.registration_number, "")
        self.assertFalse(self.user.profile_photo)

        # Competition history remains linked to the tombstone row.
        self.registration.refresh_from_db()
        self.assertEqual(self.registration.user_id, self.user.pk)
        self.assertEqual(self.registration.university_id, self.kiut.pk)
        self.assertEqual(self.registration.registration_number, "REG/PROFILE")
        self.assertTrue(
            AuditLog.objects.filter(action_code="account.deleted", target_id=str(self.user.pk)).exists()
        )

        # Another participant is unaffected and keeps their session.
        self.other.refresh_from_db()
        self.assertTrue(self.other.is_active)
        self.assertEqual(other_client.get("/api/v1/auth/profile/").status_code, 200)

    def test_guest_can_delete_own_account(self):
        guest = self.make_participant(
            "guestdelete@example.ac.tz", category="GUEST", university=self.kiut
        )
        guest_client = self.participant_client(guest)
        response = guest_client.post(
            "/api/v1/auth/account/delete/",
            {"current_password": "Correct-Horse-Battery-9", "confirm": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(guest_client),
        )
        self.assertEqual(response.status_code, 204, response.content)
        guest.refresh_from_db()
        self.assertTrue(guest.is_anonymized)
        self.assertFalse(guest.is_active)

    def test_administrator_account_cannot_self_delete(self):
        from apps.accounts.models import RoleAssignment

        admin = self.make_admin(email="protected-admin@example.ac.tz", mfa_enabled=False)
        admin_client = self.admin_client(admin)
        response = admin_client.post(
            "/api/v1/auth/account/delete/",
            {"current_password": "Admin-Password-2026!", "confirm": True},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(admin_client),
        )
        self.assertEqual(response.status_code, 403, response.content)
        admin.refresh_from_db()
        self.assertTrue(admin.is_active)
        self.assertFalse(admin.is_anonymized)
        self.assertTrue(RoleAssignment.objects.filter(user=admin).exists())
        self.assertEqual(admin_client.get("/api/v1/auth/profile/").status_code, 200)

    def test_participant_search_and_public_profile_hide_private_fields_and_opt_out(self):
        response = self.client.get("/api/v1/auth/participants/search/?q=other")
        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["count"], 1)
        row = data["results"][0]
        self.assertEqual(row["username"], "otheruser")
        self.assertEqual(row["full_name"], "Other Person")
        self.assertEqual(row["university"]["short_name"], "KIUT")
        self.assertNotIn("email", row)
        self.assertNotIn("phone_number", row)

        profile = self.client.get("/api/v1/auth/participants/otheruser/")
        self.assertEqual(profile.status_code, 200)
        body = profile.json()
        self.assertEqual(body["full_name"], "Other Person")
        self.assertEqual(body["standing"]["rank"], 2)
        self.assertNotIn("email", body)
        self.assertNotIn("phone_number", body)
        self.assertNotIn("registration_number", body)

        self.other.public_listing_opt_out = True
        self.other.save(update_fields=["public_listing_opt_out"])
        self.assertEqual(self.client.get("/api/v1/auth/participants/search/?q=other").json()["count"], 0)
        self.assertEqual(self.client.get("/api/v1/auth/participants/otheruser/").status_code, 404)

        anonymous = APIClient()
        self.assertIn(anonymous.get("/api/v1/auth/participants/search/?q=other").status_code, (401, 403))
        self.assertIn(anonymous.get("/api/v1/auth/participants/otheruser/").status_code, (401, 403))
