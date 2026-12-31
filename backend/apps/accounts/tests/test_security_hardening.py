from unittest.mock import patch

from django.core import mail
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient, APITestCase
from rest_framework.throttling import ScopedRateThrottle

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin


class SecurityHeadersTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        cache.clear()

    def test_api_responses_have_security_headers_and_no_store_cache(self):
        response = APIClient().get("/api/v1/health/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("default-src 'none'", response["Content-Security-Policy"])
        self.assertIn("frame-ancestors 'none'", response["Content-Security-Policy"])
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertIn("camera=()", response["Permissions-Policy"])
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response["Cross-Origin-Opener-Policy"], "same-origin")


class AccessAndAuditHardeningTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        cache.clear()
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="hardening-event")
        self.allocate(self.event, self.kiut, competitor_limit=10, guest_limit=10)
        self.participant = self.make_participant(
            "participant@example.ac.tz",
            university=self.kiut,
            registration_number="KIUT/HARD1",
        )
        self.registration = Registration.objects.create(
            event=self.event,
            user=self.participant,
            university=self.kiut,
            audience=Registration.Audience.COMPETITOR,
            status=RegistrationStatus.APPROVED,
            registration_number="KIUT/HARD1",
            registration_number_normalized="KIUT/HARD1",
        )

    def test_email_change_requires_password_verification_and_keeps_old_email_until_confirmed(self):
        import re

        self.assertIsNotNone(self.participant.email_verified_at)
        client = self.participant_client(self.participant)
        mail.outbox = []
        missing_password = client.patch(
            "/api/v1/auth/profile/",
            {"email": "new-address@example.ac.tz"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(missing_password.status_code, 400, missing_password.content)
        self.assertIn("current_password", missing_password.json()["error"]["details"]["fields"])

        response = client.patch(
            "/api/v1/auth/profile/",
            {"email": "new-address@example.ac.tz", "current_password": "Correct-Horse-Battery-9"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(client),
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["email"], "participant@example.ac.tz")
        self.assertEqual(response.json()["pending_email"], "new-address@example.ac.tz")
        self.participant.refresh_from_db()
        self.assertEqual(self.participant.email, "participant@example.ac.tz")
        self.assertIsNotNone(self.participant.email_verified_at)

        verification_mail = next(message for message in mail.outbox if "/verify-email" in message.body)
        token = re.search(r"token=([^\s]+)", verification_mail.body).group(1)
        self.assertTrue(any("Email change requested" in message.subject for message in mail.outbox))
        confirmed = self.api_post(
            APIClient(),
            "/api/v1/auth/email/verify/confirm/",
            {"token": token},
        )
        self.assertEqual(confirmed.status_code, 200, confirmed.content)
        self.participant.refresh_from_db()
        self.assertEqual(self.participant.email, "new-address@example.ac.tz")
        self.assertIsNotNone(self.participant.email_verified_at)

        reused = self.api_post(
            APIClient(),
            "/api/v1/auth/email/verify/confirm/",
            {"token": token},
        )
        self.assertEqual(reused.status_code, 400, reused.content)
        self.assertEqual(reused.json()["error"]["code"], "INVALID_VERIFICATION_TOKEN")

    def test_announcement_recipient_emails_require_publish_permission(self):
        verifier = self.make_admin(email="verifier@example.ac.tz", role=RoleName.REGISTRATION_VERIFIER)
        denied = self.admin_client(verifier).get("/api/v1/admin/announcement-recipients/")
        self.assertEqual(denied.status_code, 403, denied.content)

        announcer = self.make_admin(email="announcer@example.ac.tz", role=RoleName.ANNOUNCEMENT_MANAGER)
        allowed = self.admin_client(announcer).get("/api/v1/admin/announcement-recipients/")
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertEqual(allowed.json()["results"][0]["email"], "participant@example.ac.tz")

    def test_identity_document_download_is_audited_and_not_cacheable(self):
        self.registration.college_id_document.save(
            "college-id.png",
            SimpleUploadedFile("college-id.png", b"\x89PNG\r\n\x1a\n" + b"0" * 50, content_type="image/png"),
            save=True,
        )
        self.registration.college_id_original_name = "college-id.png"
        self.registration.college_id_content_type = "image/png"
        self.registration.save(update_fields=["college_id_original_name", "college_id_content_type"])

        verifier = self.make_admin(email="docverifier@example.ac.tz", role=RoleName.REGISTRATION_VERIFIER)
        client = self.admin_client(verifier)
        response = client.get(f"/api/v1/admin/registrations/{self.registration.pk}/document/")
        self.assertEqual(response.status_code, 200)
        body = b"".join(response.streaming_content)
        self.assertTrue(body.startswith(b"\x89PNG"))
        self.assertEqual(response["Cache-Control"], "private, no-store")
        self.assertEqual(response["X-Content-Type-Options"], "nosniff")
        entry = AuditLog.objects.get(
            action_code="registration.document_downloaded",
            target_type="registration",
            target_id=str(self.registration.pk),
        )
        self.assertEqual(entry.actor_id, verifier.pk)


class PublicApiThrottleTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()

    def test_public_certificate_verification_is_rate_limited(self):
        rates = {**ScopedRateThrottle.THROTTLE_RATES, "public_certificate_verify": "2/minute"}
        with patch.object(ScopedRateThrottle, "THROTTLE_RATES", rates):
            for _ in range(2):
                response = self.client.get("/api/v1/certificates/verify/KIUTCTF-UNKNOWN/")
                self.assertEqual(response.status_code, 404, response.content)
            blocked = self.client.get("/api/v1/certificates/verify/KIUTCTF-UNKNOWN/")
        self.assertEqual(blocked.status_code, 429, blocked.content)
        self.assertEqual(blocked.json()["error"]["code"], "RATE_LIMITED")
        self.assertIn("Retry-After", blocked)
        cache.clear()

    def test_certificate_reference_uses_high_entropy_token(self):
        from apps.certificates import services

        reference = services._new_reference(self.make_event(slug="entropy-event"))
        suffix = reference.rsplit("-", 1)[1]
        self.assertEqual(len(suffix), 16)
        self.assertTrue(all(character in "0123456789ABCDEF" for character in suffix))
