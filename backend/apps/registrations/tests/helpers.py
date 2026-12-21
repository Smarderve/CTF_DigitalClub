from datetime import timedelta

from django.conf import settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts import mfa
from apps.accounts.models import RoleAssignment, User
from apps.accounts.roles import RoleName
from apps.accounts.tests.utils import ApiTestMixin
from apps.events.models import Event
from apps.events.services import ensure_event_allocations

PARTICIPANT_PASSWORD = "Correct-Horse-Battery-9"
ADMIN_PASSWORD = "Admin-Password-2026!"


class Phase2TestMixin(ApiTestMixin):
    def make_participant(
        self,
        email: str,
        *,
        category: str = "COMPETITOR",
        university=None,
        registration_number: str | None = None,
        role: str | None = None,
        with_password: bool = True,
        mfa_enabled: bool = False,
        email_verified: bool = True,
    ):
        university = university or self.make_university()
        if registration_number is None:
            registration_number = f"REG/{email}" if category == "COMPETITOR" else ""
        user = User.objects.create_user(
            email=email,
            username=email.split("@", 1)[0].replace(".", "_")[:30],
            password=PARTICIPANT_PASSWORD if with_password else None,
            full_name="Test Participant",
            account_category=category,
            account_status=User.AccountStatus.ACTIVE,
            university=university,
            registration_number=registration_number,
            consent_accepted=True,
            consent_accepted_at=timezone.now(),
            consent_version=settings.CONSENT_VERSION,
            email_verified_at=timezone.now() if email_verified else None,
            is_active=True,
        )
        if role:
            RoleAssignment.objects.create(user=user, role=role, reason="test setup")
        if mfa_enabled:
            secret = mfa.generate_secret()
            user.mfa_secret_encrypted = mfa.encrypt_secret(secret)
            user.mfa_enabled = True
            user.mfa_confirmed_at = timezone.now()
            user.save()
            user._test_mfa_secret = secret
        user.refresh_from_db()
        user.clear_permission_cache()
        return user

    def make_event(
        self,
        *,
        state: str = Event.State.REGISTRATION_OPEN,
        slug: str = "kiut-cyber-ctf-2026",
        **overrides,
    ) -> Event:
        now = timezone.now()
        data = {
            "name": "KIUT Cyber CTF 2026",
            "slug": slug,
            "description": "Annual capture the flag competition.",
            "rules_text": "Play individually and follow the code of conduct.",
            "state": state,
            "timezone": "Africa/Dar_es_Salaam",
            "registration_opens_at": now - timedelta(hours=2),
            "registration_closes_at": now + timedelta(days=2),
            "starts_at": now + timedelta(days=3),
            "ends_at": now + timedelta(days=4),
        }
        data.update(overrides)
        event = Event.objects.create(**data)
        ensure_event_allocations(event)
        return event

    def admin_client(self, admin, password: str = ADMIN_PASSWORD) -> APIClient:
        client = APIClient()
        self.login_admin(client, admin, password)
        return client

    def participant_client(self, user) -> APIClient:
        client = APIClient()
        response = self.login(client, user.username, PARTICIPANT_PASSWORD)
        assert response.status_code == 200, response.content
        return client

    def allocate(self, event: Event, university, *, competitor_limit=5, guest_limit=10):
        from apps.universities.models import UniversityAllocation

        allocation, _ = UniversityAllocation.objects.update_or_create(
            event=event,
            university=university,
            defaults={"competitor_limit": competitor_limit, "guest_limit": guest_limit},
        )
        return allocation

    def event_payload(self, **overrides):
        now = timezone.now()
        payload = {
            "name": "KIUT Cyber CTF 2026",
            "slug": "kiut-cyber-ctf-2026",
            "description": "Annual capture the flag competition.",
            "rules_text": "Play individually and follow the code of conduct.",
            "timezone": "Africa/Dar_es_Salaam",
            "registration_opens_at": (now - timedelta(hours=2)).isoformat(),
            "registration_closes_at": (now + timedelta(days=2)).isoformat(),
            "starts_at": (now + timedelta(days=3)).isoformat(),
            "ends_at": (now + timedelta(days=4)).isoformat(),
        }
        payload.update(overrides)
        return payload
