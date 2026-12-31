"""Complete public account + configured competition registration with atomic slot reservation."""

import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts import usernames as username_utils
from apps.accounts.models import User
from apps.audit import services as audit
from apps.events.models import Event
from apps.notifications import services as notifications
from apps.notifications.models import Notification
from apps.registrations import services as registration_services
from apps.registrations.models import Registration, RegistrationStatus
from apps.universities.models import University, UniversityAllocation
from common.exceptions import ApiError
from common.policy import development_mode


def _validation_error(fields: dict[str, list[str]]) -> ApiError:
    return ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": fields})


def _resolve_university(university, other_university: str) -> tuple[University, bool]:
    other = " ".join((other_university or "").split())
    if other:
        if len(other) > 150:
            raise _validation_error({"other_university": ["Enter the university name (150 characters or fewer)."]})
        existing = University.objects.filter(name__iexact=other, active=True).first()
        if existing is not None:
            return existing, False
        short_name = ""
        for _ in range(10):
            candidate = f"OTHER-{secrets.token_hex(3).upper()}"
            if not University.objects.filter(short_name=candidate).exists():
                short_name = candidate
                break
        if not short_name:
            raise ApiError("UNIVERSITY_CREATE_FAILED", "Could not register the institution. Try again.", 500)
        created = University.objects.create(
            name=other,
            short_name=short_name,
            type=University.Type.OTHER,
            is_unlisted=True,
            active=True,
        )
        return created, True
    if university is None:
        raise _validation_error({"university": ["Choose a university, or choose Other and enter its name."]})
    resolved = University.objects.filter(pk=getattr(university, "pk", university), active=True).first()
    if resolved is None:
        raise _validation_error({"university": ["Choose an active college or university."]})
    return resolved, False


def _capacity_error(event: Event, university: University, audience: str, selected: dict) -> ApiError:
    details = {
        "university": university.pk,
        "university_short_name": university.short_name,
        "audience": audience,
        "contact": registration_services.event_contact_payload(event),
    }
    if audience == Registration.Audience.COMPETITOR:
        if selected["both_full"]:
            return ApiError(
                "ALL_CAPACITY_FULL",
                "No Positions Available. There are currently no remaining positions for your university. "
                "Please contact KIUT Digital Club leadership to enquire about additional allocation.",
                409,
                details,
            )
        return ApiError(
            "COMPETITOR_CAPACITY_FULL",
            "No Positions Available. Competitor positions for your university are fully booked.",
            409,
            details,
        )
    if selected["both_full"]:
        return ApiError(
            "ALL_CAPACITY_FULL",
            "No Positions Available. There are currently no remaining positions for your university. "
            "Please contact KIUT Digital Club leadership to enquire about additional allocation.",
            409,
            details,
        )
    return ApiError(
        "GUEST_CAPACITY_FULL",
        "No Positions Available. Attendee positions for your university are fully booked.",
        409,
        details,
    )


def _reserve_registration_rows(
    *,
    event: Event,
    university: University,
    audience: str,
    first_name: str,
    last_name: str,
    username: str,
    email: str,
    phone_number: str,
    gender: str,
    password: str,
    consent: bool,
    request=None,
    now=None,
) -> Registration:
    now = now or timezone.now()
    if audience not in (Registration.Audience.COMPETITOR, Registration.Audience.GUEST):
        raise _validation_error({"audience": ["Choose Attendee or Competitor."]})
    if not consent:
        raise _validation_error({"consent": ["You must accept the privacy notice and consent to register."]})
    email = (email or "").strip().lower()
    username = username_utils.normalize_username(username)
    errors = username_utils.username_errors(username)
    if errors:
        raise _validation_error({"username": errors})
    if username_utils.username_exists(username):
        raise ApiError(
            "USERNAME_TAKEN",
            "Username is already taken.",
            409,
            {
                "fields": {"username": ["Username is already taken."]},
                "suggestions": username_utils.suggest_usernames(username, limit=4),
            },
        )
    if User.objects.filter(email=email).exists():
        raise ApiError(
            "EMAIL_ACCOUNT_EXISTS",
            "An account with this email address already exists. Log in or reset your password.",
            409,
            {"fields": {"email": ["An account with this email address already exists."]}},
        )

    full_name = f"{first_name} {last_name}".strip()
    candidate = User(
        email=email,
        username=username,
        first_name=first_name,
        last_name=last_name,
        full_name=full_name,
        phone_number=phone_number,
        gender=gender,
        university=university,
        account_category=audience,
    )
    try:
        validate_password(password, user=candidate)
    except DjangoValidationError as exc:
        raise _validation_error({"password": list(exc.messages)})

    allocation = registration_services._ensure_allocation(event, university)
    dev_mode = development_mode()
    try:
        with transaction.atomic():
            registration_services._increment_capacity(event, allocation, audience)
            user = User.objects.create_user(
                email=email,
                username=username,
                password=password,
                first_name=first_name,
                last_name=last_name,
                full_name=full_name,
                phone_number=phone_number,
                gender=gender,
                account_category=audience,
                account_status=User.AccountStatus.ACTIVE,
                email_verified_at=now if dev_mode else None,
                university=university,
                registration_number="",
                registration_number_normalized="",
                consent_accepted=True,
                consent_accepted_at=now,
                consent_version=settings.CONSENT_VERSION,
                is_active=True,
            )
            deadline = now + timedelta(hours=registration_services.REVIEW_WINDOW_HOURS)
            registration = Registration.objects.create(
                event=event,
                user=user,
                university=university,
                audience=audience,
                status=RegistrationStatus.SLOT_RESERVED,
                registration_number="",
                registration_number_normalized="",
                submitted_at=now,
                reservation_created_at=now,
                review_deadline_at=deadline,
                original_review_deadline_at=deadline,
            )
            registration_services._record_transition(
                registration,
                "",
                RegistrationStatus.SLOT_RESERVED,
                user,
                "Application submitted and slot reserved",
            )
            if dev_mode:
                registration.status = RegistrationStatus.APPROVED
                registration.verification_status = Registration.VerificationStatus.VERIFIED
                registration.verified_at = now
                registration.decision = Registration.Decision.APPROVED
                registration.decided_at = now
                registration.decision_reason = "Automatically approved in development mode."
                registration.save(
                    update_fields=[
                        "status",
                        "verification_status",
                        "verified_at",
                        "decision",
                        "decided_at",
                        "decision_reason",
                        "updated_at",
                    ]
                )
                registration_services._record_transition(
                    registration,
                    RegistrationStatus.SLOT_RESERVED,
                    RegistrationStatus.APPROVED,
                    user,
                    "Automatically approved in development mode",
                )
            else:
                registration.status = RegistrationStatus.UNDER_REVIEW
                registration.save(update_fields=["status", "updated_at"])
                registration_services._record_transition(
                    registration,
                    RegistrationStatus.SLOT_RESERVED,
                    RegistrationStatus.UNDER_REVIEW,
                    user,
                    "Queued for review",
                )
            audit.record(
                actor=user,
                action_code="auth.register",
                target_type="user",
                target_id=user.pk,
                request=request,
                after={
                    "account_category": audience,
                    "university_id": university.pk,
                    "university_is_unlisted": university.is_unlisted,
                    "username": username,
                },
            )
            audit.record(
                actor=user,
                action_code="registration.application_submitted",
                target_type="registration",
                target_id=registration.pk,
                event_id=event.pk,
                request=request,
                after={
                    "audience": audience,
                    "status": registration.status,
                    "university_id": university.pk,
                    "university_is_unlisted": university.is_unlisted,
                    "review_deadline_at": deadline.isoformat(),
                    "username": username,
                },
            )
            role_label = "Competitor" if audience == Registration.Audience.COMPETITOR else "Attendee"
            if dev_mode:
                notifications.notify(
                    user=user,
                    event=event,
                    kind=Notification.Kind.APPLICATION_RECEIVED,
                    title="Registration approved",
                    message=(
                        f"Your {role_label} registration for {event.name} is approved "
                        "for development testing. You now have immediate access."
                    ),
                    data={"registration_id": registration.pk, "event_slug": event.slug},
                )
            else:
                notifications.notify(
                    user=user,
                    event=event,
                    kind=Notification.Kind.APPLICATION_RECEIVED,
                    title="Application received",
                    message=(
                        f"Your {role_label.lower()} registration for {event.name} was received and you can access the competition now. "
                        f"It will be reviewed within {registration_services.REVIEW_WINDOW_HOURS} hours."
                    ),
                    data={"registration_id": registration.pk, "event_slug": event.slug},
                )
            notifications.notify(
                user=user,
                event=event,
                kind=Notification.Kind.RESERVATION_CREATED,
                title="Place reserved",
                message=(
                    f"A place at {university.name} is reserved for you. "
                    f"The review deadline is {deadline.isoformat()}."
                ),
                data={
                    "registration_id": registration.pk,
                    "event_slug": event.slug,
                    "review_deadline_at": deadline.isoformat(),
                },
            )
            return registration_services._refresh(registration)
    except registration_services._CapacityError as exc:
        details = {
            "university": university.pk,
            "university_short_name": university.short_name,
            "audience": audience,
            "contact": registration_services.event_contact_payload(event),
            "scope": str(exc),
        }
        if audience == Registration.Audience.COMPETITOR:
            raise ApiError(
                "COMPETITOR_CAPACITY_FULL",
                "No Positions Available. Competitor positions for your university are fully booked.",
                409,
                details,
            )
        raise ApiError(
            "ALL_CAPACITY_FULL",
            "No Positions Available. There are currently no remaining positions for your university. "
            "Please contact KIUT Digital Club leadership to enquire about additional allocation.",
            409,
            details,
        )
    except Exception as exc:
        from apps.accounts import avatars

        if isinstance(exc, avatars.AvatarVariantExhausted):
            raise ApiError(
                "AVATAR_VARIANTS_EXHAUSTED",
                "No unique default avatar variants are available. Contact the organisers.",
                503,
            ) from exc
        if not isinstance(exc, IntegrityError):
            raise
        if User.objects.filter(username__iexact=username).exists():
            raise ApiError(
                "USERNAME_TAKEN",
                "Username is already taken.",
                409,
                {
                    "fields": {"username": ["Username is already taken."]},
                    "suggestions": username_utils.suggest_usernames(username, limit=4),
                },
            )
        if User.objects.filter(email=email).exists():
            raise ApiError(
                "EMAIL_ACCOUNT_EXISTS",
                "An account with this email address already exists. Log in or reset your password.",
                409,
                {"fields": {"email": ["An account with this email address already exists."]}},
            )
        raise ApiError("REGISTRATION_FAILED", "Registration could not be completed. Try again.", 409)


def register_account_and_application(
    *,
    first_name: str,
    last_name: str,
    username: str,
    email: str,
    phone_number: str,
    password: str,
    university=None,
    other_university: str = "",
    gender: str = User.Gender.RATHER_NOT_SAY,
    audience: str,
    consent: bool,
    request=None,
    now=None,
) -> Registration:
    """Validate the short registration form and reserve a place for the configured competition."""
    now = now or timezone.now()
    event = registration_services.configured_event()
    registration_services._assert_registration_open(event, now)
    resolved_university, created_university = _resolve_university(university, other_university)
    allocation = registration_services._ensure_allocation(event, resolved_university)
    selected = registration_services.allocation_option_payload(event, allocation, now)

    if audience == Registration.Audience.COMPETITOR and not selected["challenger"]["available"]:
        if created_university:
            UniversityAllocation.objects.filter(pk=allocation.pk).delete()
            University.objects.filter(pk=resolved_university.pk).delete()
        raise _capacity_error(event, resolved_university, audience, selected)
    if audience == Registration.Audience.GUEST and not selected["guest"]["available"]:
        if created_university:
            UniversityAllocation.objects.filter(pk=allocation.pk).delete()
            University.objects.filter(pk=resolved_university.pk).delete()
        raise _capacity_error(event, resolved_university, audience, selected)

    first_name = " ".join((first_name or "").split())
    last_name = " ".join((last_name or "").split())
    phone_number = " ".join((phone_number or "").split())
    try:
        return _reserve_registration_rows(
            event=event,
            university=resolved_university,
            audience=audience,
            first_name=first_name,
            last_name=last_name,
            username=username,
            email=email,
            phone_number=phone_number,
            gender=gender,
            password=password,
            consent=consent,
            request=request,
            now=now,
        )
    except Exception:
        if created_university and not Registration.objects.filter(university=resolved_university).exists():
            UniversityAllocation.objects.filter(pk=allocation.pk).delete()
            University.objects.filter(pk=resolved_university.pk).delete()
        raise
