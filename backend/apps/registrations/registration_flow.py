"""Complete public account + event registration with atomic slot reservation."""

from datetime import timedelta

from django.conf import settings
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts import usernames as username_utils
from apps.accounts.models import User, normalize_registration_number
from apps.audit import services as audit
from apps.events.models import Event
from apps.notifications import services as notifications
from apps.notifications.models import Notification
from apps.registrations import services as registration_services
from apps.registrations.models import (
    ACTIVE_APPLICATION_STATUSES,
    Registration,
    RegistrationStatus,
)
from apps.universities.models import University, UniversityAllocation
from common.exceptions import ApiError


def _validation_error(fields: dict[str, list[str]]) -> ApiError:
    return ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": fields})


def _reserve_registration_rows(
    *,
    event: Event,
    university: University,
    audience: str,
    full_name: str,
    username: str,
    email: str,
    password: str,
    registration_number: str,
    consent: bool,
    college_id_file,
    document_meta: dict,
    request=None,
    now=None,
) -> Registration:
    now = now or timezone.now()
    if audience not in (Registration.Audience.COMPETITOR, Registration.Audience.GUEST):
        raise _validation_error({"audience": ["Choose Challenger or Guest."]})
    if not consent:
        raise _validation_error({"consent": ["You must accept the privacy notice and consent to register."]})
    registration_number = (registration_number or "").strip()
    normalized = normalize_registration_number(registration_number)
    if not registration_number or not normalized:
        raise _validation_error(
            {"registration_number": ["Enter your student ID or college registration number."]}
        )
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
    if Registration.objects.filter(
        event=event,
        university=university,
        registration_number_normalized=normalized,
        status__in=ACTIVE_APPLICATION_STATUSES,
    ).exists():
        raise _validation_error(
            {
                "registration_number": [
                    "This student ID is already registered for this event at this university."
                ]
            }
        )

    candidate = User(
        email=email,
        username=username,
        full_name=full_name,
        university=university,
        account_category=audience,
    )
    try:
        validate_password(password, user=candidate)
    except DjangoValidationError as exc:
        raise _validation_error({"password": list(exc.messages)})

    allocation = registration_services._ensure_allocation(event, university)
    saved_file_name = ""
    registration = None
    try:
        with transaction.atomic():
            registration_services._increment_capacity(event, allocation, audience)
            user = User.objects.create_user(
                email=email,
                username=username,
                password=password,
                full_name=full_name,
                account_category=audience,
                account_status=User.AccountStatus.PENDING_VERIFICATION,
                university=university,
                registration_number=registration_number,
                registration_number_normalized=normalized,
                consent_accepted=True,
                consent_accepted_at=now,
                consent_version=settings.CONSENT_VERSION,
                is_active=True,
            )
            deadline = now + timedelta(hours=registration_services.REVIEW_WINDOW_HOURS)
            registration = Registration(
                event=event,
                user=user,
                university=university,
                audience=audience,
                status=RegistrationStatus.UNDER_REVIEW,
                registration_number=registration_number,
                registration_number_normalized=normalized,
                submitted_at=now,
                reservation_created_at=now,
                review_deadline_at=deadline,
                original_review_deadline_at=deadline,
                college_id_original_name=document_meta["original_name"],
                college_id_content_type=document_meta["content_type"],
                college_id_size=document_meta["size"],
                college_id_sha256=document_meta["sha256"],
                college_id_uploaded_at=now,
            )
            registration.college_id_document.save(
                f"college-id.{document_meta['extension']}", college_id_file, save=False
            )
            saved_file_name = registration.college_id_document.name
            registration.save()
            registration_services._record_transition(
                registration, "", RegistrationStatus.SLOT_RESERVED, user,
                "Application submitted and slot reserved",
            )
            registration_services._record_transition(
                registration,
                RegistrationStatus.SLOT_RESERVED,
                RegistrationStatus.UNDER_REVIEW,
                user,
                "Queued for verification and approval",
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
                    "status": RegistrationStatus.UNDER_REVIEW,
                    "university_id": university.pk,
                    "review_deadline_at": deadline.isoformat(),
                    "college_id_uploaded": True,
                    "username": username,
                },
            )
            notifications.notify(
                user=user,
                event=event,
                kind=Notification.Kind.APPLICATION_RECEIVED,
                title="Application received",
                message=(
                    f"Your {'Challenger' if audience == Registration.Audience.COMPETITOR else 'Guest'} "
                    f"application for {event.name} was received. It will be reviewed within "
                    f"{registration_services.REVIEW_WINDOW_HOURS} hours."
                ),
                data={"registration_id": registration.pk, "event_slug": event.slug},
            )
            notifications.notify(
                user=user,
                event=event,
                kind=Notification.Kind.RESERVATION_CREATED,
                title="Place reserved",
                message=(
                    f"A place at {university.short_name} is reserved for you. "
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
        if saved_file_name:
            try:
                registration.college_id_document.storage.delete(saved_file_name)
            except Exception:
                pass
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
                "No Positions Available. Challenger positions for your college are fully booked.",
                409,
                details,
            )
        raise ApiError(
            "ALL_CAPACITY_FULL",
            "No Positions Available. There are currently no remaining positions for your college. "
            "Please contact KIUT Digital Club leadership to enquire about additional allocation.",
            409,
            details,
        )
    except IntegrityError:
        if saved_file_name:
            try:
                registration.college_id_document.storage.delete(saved_file_name)
            except Exception:
                pass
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
        raise _validation_error(
            {
                "registration_number": [
                    "This student ID is already registered for this event at this university."
                ]
            }
        )
    except Exception:
        if saved_file_name:
            try:
                registration.college_id_document.storage.delete(saved_file_name)
            except Exception:
                pass
        raise


def register_account_and_application(
    *,
    event_slug: str,
    audience: str,
    full_name: str,
    username: str,
    email: str,
    password: str,
    university: University,
    registration_number: str,
    consent: bool,
    college_id_file,
    request=None,
    now=None,
) -> Registration:
    """Validate the complete Stage 1 + Stage 2 form, then reserve atomically."""
    now = now or timezone.now()
    event = Event.objects.filter(slug=event_slug).first()
    if event is None:
        raise ApiError("NOT_FOUND", "Event not found.", 404)
    registration_services._assert_registration_open(event, now)
    university = University.objects.filter(
        pk=getattr(university, "pk", university), active=True
    ).first()
    if university is None:
        raise _validation_error({"university": ["Choose an active college or university."]})
    allocation = registration_services._ensure_allocation(event, university)
    selected = registration_services.allocation_option_payload(event, allocation, now)

    if audience == Registration.Audience.COMPETITOR and not selected["challenger"]["available"]:
        details = {
            "university": university.pk,
            "university_short_name": university.short_name,
            "audience": audience,
            "contact": registration_services.event_contact_payload(event),
        }
        if selected["both_full"]:
            raise ApiError(
                "ALL_CAPACITY_FULL",
                "No Positions Available. There are currently no remaining positions for your college. "
                "Please contact KIUT Digital Club leadership to enquire about additional allocation.",
                409,
                details,
            )
        raise ApiError(
            "COMPETITOR_CAPACITY_FULL",
            "No Positions Available. Challenger positions for your college are fully booked.",
            409,
            details,
        )
    if audience == Registration.Audience.GUEST and not selected["guest"]["available"]:
        details = {
            "university": university.pk,
            "university_short_name": university.short_name,
            "audience": audience,
            "contact": registration_services.event_contact_payload(event),
        }
        if selected["both_full"]:
            raise ApiError(
                "ALL_CAPACITY_FULL",
                "No Positions Available. There are currently no remaining positions for your college. "
                "Please contact KIUT Digital Club leadership to enquire about additional allocation.",
                409,
                details,
            )
        raise ApiError(
            "GUEST_CAPACITY_FULL",
            "No Positions Available. Guest positions for your college are fully booked.",
            409,
            details,
        )

    document_meta = registration_services.validate_college_id_upload(college_id_file)
    full_name = " ".join((full_name or "").split())
    try:
        return _reserve_registration_rows(
            event=event,
            university=university,
            audience=audience,
            full_name=full_name,
            username=username,
            email=email,
            password=password,
            registration_number=registration_number,
            consent=consent,
            college_id_file=college_id_file,
            document_meta=document_meta,
            request=request,
            now=now,
        )
    finally:
        try:
            college_id_file.seek(0)
        except Exception:
            pass
