import pyotp
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.accounts import mfa
from apps.accounts.models import RoleAssignment, User
from apps.events.models import Event
from apps.events.services import ensure_event_allocations
from apps.universities.models import University, UniversityAllocation


def sample_png(name: str = "college-id.png", content: bytes | None = None, content_type: str = "image/png"):
    data = content if content is not None else b"\x89PNG\r\n\x1a\n" + b"0" * 200
    return SimpleUploadedFile(name, data, content_type=content_type)


class ApiTestMixin:
    csrf_header = "HTTP_X_CSRFTOKEN"

    def make_university(self, short_name="KIUT", name="KIUT"):
        return University.objects.get_or_create(
            short_name=short_name,
            defaults={"name": name, "type": University.Type.KIUT if short_name == "KIUT" else University.Type.OTHER},
        )[0]

    def make_open_event(self, *, slug="test-ctf", university=None, **overrides):
        now = timezone.now()
        defaults = {
            "name": "Test Cyber CTF",
            "slug": slug,
            "state": Event.State.REGISTRATION_OPEN,
            "timezone": "Africa/Dar_es_Salaam",
            "registration_opens_at": now - timezone.timedelta(days=1) if hasattr(timezone, "timedelta") else now,
            "registration_closes_at": now + timezone.timedelta(days=2),
            "starts_at": now + timezone.timedelta(days=3),
            "ends_at": now + timezone.timedelta(days=4),
        }
        from datetime import timedelta

        defaults.update(
            {
                "registration_opens_at": now - timedelta(days=1),
                "registration_closes_at": now + timedelta(days=2),
                "starts_at": now + timedelta(days=3),
                "ends_at": now + timedelta(days=4),
            }
        )
        defaults.update(overrides)
        event, created = Event.objects.get_or_create(slug=slug, defaults=defaults)
        if created:
            ensure_event_allocations(event)
        if university is not None:
            UniversityAllocation.objects.get_or_create(
                event=event,
                university=university,
                defaults={"competitor_limit": 50, "guest_limit": 50},
            )
        return event

    def csrf_token(self, client):
        client.get("/api/v1/auth/session/")
        cookie = client.cookies.get(settings.CSRF_COOKIE_NAME)
        return cookie.value if cookie else ""

    def api_post(self, client, url, data=None, **extra):
        token = self.csrf_token(client)
        return client.post(url, data or {}, format="json", **{self.csrf_header: token}, **extra)

    def register_payload(self, **overrides):
        university = overrides.pop("university", None)
        if university is None:
            university = self.make_university()
        university_id = getattr(university, "pk", university)
        event = overrides.pop("event", None)
        if event is None:
            event = self.make_open_event(university=University.objects.filter(pk=university_id).first())
        password = overrides.get("password", "Correct-Horse-Battery-9")
        payload = {
            "event": getattr(event, "slug", event),
            "audience": "COMPETITOR",
            "full_name": "Amina Juma",
            "username": "shadow",
            "email": "amina@example.ac.tz",
            "password": password,
            "password_confirm": overrides.pop("password_confirm", password),
            "university": university_id,
            "registration_number": "KIUT/BCS/2024/0123",
            "college_id_image": sample_png(),
            "consent": True,
        }
        payload.update(overrides)
        return payload

    def register(self, client, **overrides):
        payload = self.register_payload(**overrides)
        token = self.csrf_token(client)
        return client.post(
            "/api/v1/auth/register/",
            payload,
            format="multipart",
            **{self.csrf_header: token},
        )

    def login(self, client, email, password):
        return self.api_post(client, "/api/v1/auth/login/", {"identifier": email, "password": password})

    def login_regular(self, client, email="amina@example.ac.tz", password="Correct-Horse-Battery-9"):
        return self.login(client, email, password)

    def make_admin(self, email="admin@example.ac.tz", password="Admin-Password-2026!", role="Super Administrator", university=False, mfa_enabled=True):
        university_obj = self.make_university() if university else None
        user = User.objects.create_user(
            email=email,
            username=email.split("@", 1)[0].replace(".", "_")[:30],
            password=password,
            full_name="Admin User",
            account_category=User.AccountCategory.ADMINISTRATOR if not university else User.AccountCategory.COMPETITOR,
            account_status=User.AccountStatus.ACTIVE,
            university=university_obj,
            consent_accepted=True,
            consent_accepted_at=timezone.now(),
            consent_version=settings.CONSENT_VERSION,
            is_active=True,
        )
        RoleAssignment.objects.create(user=user, role=role, reason="test setup")
        secret = ""
        if mfa_enabled:
            secret = mfa.generate_secret()
            user.mfa_secret_encrypted = mfa.encrypt_secret(secret)
            user.mfa_enabled = True
            user.mfa_confirmed_at = timezone.now()
            user.save()
        user._test_mfa_secret = secret
        return user

    def login_admin(self, client, user, password="Admin-Password-2026!"):
        step = self.login(client, user.email, password)
        assert step.status_code == 200, step.content
        body = step.json()
        assert body.get("mfa_required") is True, body
        assert body.get("enrollment_required") is False, body
        challenge = body["challenge_token"]
        code = pyotp.TOTP(user._test_mfa_secret).now()
        verified = self.api_post(
            client,
            "/api/v1/auth/mfa/verify/",
            {"challenge_token": challenge, "code": code},
        )
        assert verified.status_code == 200, verified.content
        return verified
