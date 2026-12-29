"""Account, authentication, MFA and administrator-permission services.

All rules live here; views and serializers only translate HTTP.
"""

import io
import logging
import uuid
from datetime import timedelta

import qrcode
import qrcode.image.svg
from django.conf import settings
from django.contrib.auth import login as django_login
from django.contrib.auth import logout as django_logout
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.hashers import check_password, make_password
from django.contrib.auth.password_validation import validate_password
from django.core import signing
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.accounts import mfa as mfa_utils
from apps.accounts.models import (
    LoginAttempt,
    PermissionGrant,
    RoleAssignment,
    User,
    normalize_registration_number,
)
from apps.accounts.roles import ALL_PERMISSION_CODES, ROLE_BUNDLES, PermissionCode, RoleName
from apps.audit import services as audit
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.universities.models import University
from common.exceptions import ApiError
from common.policy import (
    active_account_statuses,
    approved_registration_statuses,
    development_mode,
    ensure_participant_access,
)

logger = logging.getLogger("apps.accounts")
MFA_CHALLENGE_SALT = "kiut-ctf.mfa.challenge"
MFA_CHALLENGE_MAX_AGE = 10 * 60
_DUMMY_HASH = make_password("dummy-password-for-timing-equalisation")


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _normalize_email(email: str) -> str:
    return (email or "").strip().lower()


def mark_email_verified(user: User, *, when=None) -> User:
    """Record a confirmed email address from a future approved provider callback.

    This function is the single integration point for an email verification provider.
    It is intentionally not exposed through an HTTP endpoint: no provider has been
    selected, so the application must not claim that email verification is available.
    """
    if user.email_verified_at is not None:
        return user
    now = when or timezone.now()
    user.email_verified_at = now
    user.save(update_fields=["email_verified_at", "updated_at"])
    audit.record(
        actor=None,
        action_code="account.email_verified",
        target_type="user",
        target_id=user.pk,
        reason="Email ownership confirmed",
        after={"email_verified": True},
    )
    return user


def _identifier_hash(identifier: str) -> str:
    cleaned = (identifier or "").strip().lower()
    return audit.hash_identifier("login:" + cleaned)


def _ip_hash(ip: str) -> str:
    if not ip:
        return ""
    return audit.hash_identifier("ip:" + ip)


def _client_ip(request) -> str:
    return audit.client_ip(getattr(request, "_request", request))


def _record_attempt(email: str, ip: str, outcome: str) -> None:
    identifier = _identifier_hash(email)
    iph = _ip_hash(ip)
    LoginAttempt.objects.create(identifier_hash=identifier, ip_hash=iph, outcome=outcome)
    if outcome == LoginAttempt.Outcome.SUCCESS:
        LoginAttempt.objects.filter(identifier_hash=identifier).exclude(
            outcome=LoginAttempt.Outcome.SUCCESS
        ).delete()


def _throttle_remaining(email: str, ip: str, now) -> int:
    window_start = now - timedelta(seconds=settings.LOGIN_FAILURE_WINDOW_SECONDS)
    identifier = _identifier_hash(email)
    identifier_failures = LoginAttempt.objects.filter(
        identifier_hash=identifier,
        outcome=LoginAttempt.Outcome.INVALID_CREDENTIALS,
        created_at__gte=window_start,
    ).count()
    if identifier_failures >= settings.LOGIN_MAX_FAILURES:
        return settings.LOGIN_LOCKOUT_SECONDS
    if ip:
        ip_failures = LoginAttempt.objects.filter(
            ip_hash=_ip_hash(ip),
            outcome=LoginAttempt.Outcome.INVALID_CREDENTIALS,
            created_at__gte=window_start,
        ).count()
        if ip_failures >= settings.LOGIN_MAX_FAILURES * 4:
            return settings.LOGIN_LOCKOUT_SECONDS
    return 0


def _mfa_throttle_remaining(user: User, now) -> int:
    window_start = now - timedelta(seconds=settings.LOGIN_FAILURE_WINDOW_SECONDS)
    failures = LoginAttempt.objects.filter(
        identifier_hash=_identifier_hash(user.email),
        outcome=LoginAttempt.Outcome.MFA_FAILED,
        created_at__gte=window_start,
    ).count()
    if failures >= settings.LOGIN_MAX_FAILURES:
        return settings.LOGIN_LOCKOUT_SECONDS
    return 0


def _validate_password_or_error(password: str, user: User, field: str = "password") -> None:
    try:
        validate_password(password, user=user)
    except DjangoValidationError as exc:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {field: list(exc.messages)}},
        )


# ---------------------------------------------------------------------------
# Registration
# ---------------------------------------------------------------------------

@transaction.atomic
def register_user(
    *,
    audience: str,
    full_name: str,
    email: str,
    password: str,
    university: University,
    registration_number: str = "",
    consent: bool,
    request=None,
) -> User:
    if audience not in (User.AccountCategory.COMPETITOR, User.AccountCategory.GUEST):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"audience": ["Choose competitor or guest."]}},
        )
    if not consent:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"consent": ["You must accept the privacy notice and consent to register."]}},
        )
    email = _normalize_email(email)
    full_name = (full_name or "").strip()
    university = University.objects.filter(pk=getattr(university, "pk", university), active=True).first()
    if university is None:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"university": ["Choose an active university."]}},
        )

    registration_number = (registration_number or "").strip()
    if audience == User.AccountCategory.COMPETITOR:
        if not registration_number:
            raise ApiError(
                "VALIDATION_ERROR",
                "Some fields are invalid.",
                400,
                {"fields": {"registration_number": ["Enter your student ID or registration number."]}},
            )
        if not normalize_registration_number(registration_number):
            raise ApiError(
                "VALIDATION_ERROR",
                "Some fields are invalid.",
                400,
                {"fields": {"registration_number": ["Enter a valid student ID or registration number."]}},
            )
    else:
        registration_number = ""

    if User.objects.filter(email=email).exists():
        raise ApiError(
            "EMAIL_ACCOUNT_EXISTS",
            "An account with this email address already exists. Log in or reset your password.",
            409,
        )

    candidate = User(
        email=email,
        full_name=full_name,
        university=university,
        account_category=audience,
    )
    _validate_password_or_error(password, candidate)

    now = timezone.now()
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                email=email,
                password=password,
                full_name=full_name,
                account_category=audience,
                account_status=User.AccountStatus.ACTIVE,
                university=university,
                registration_number=registration_number,
                registration_number_normalized=normalize_registration_number(registration_number),
                consent_accepted=True,
                consent_accepted_at=now,
                consent_version=settings.CONSENT_VERSION,
                is_active=True,
            )
    except IntegrityError:
        if User.objects.filter(email=email).exists():
            raise ApiError(
                "EMAIL_ACCOUNT_EXISTS",
                "An account with this email address already exists. Log in or reset your password.",
                409,
            )
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"registration_number": ["This registration number is already registered at this university."]}},
        )
    except Exception as exc:
        from apps.accounts import avatars

        if isinstance(exc, avatars.AvatarVariantExhausted):
            raise ApiError(
                "AVATAR_VARIANTS_EXHAUSTED",
                "No unique default avatar variants are available. Contact the organisers.",
                503,
            ) from exc
        raise

    audit.record(
        actor=user,
        action_code="auth.register",
        target_type="user",
        target_id=user.pk,
        request=request,
        after={"account_category": audience, "university_id": university.pk},
        outcome=AuditLog.Outcome.SUCCESS,
    )
    return user


# ---------------------------------------------------------------------------
# Login / sessions / MFA
# ---------------------------------------------------------------------------

def _make_mfa_challenge(user: User) -> str:
    payload = {"uid": user.pk, "hash": user.get_session_auth_hash()[:16]}
    return signing.dumps(payload, salt=MFA_CHALLENGE_SALT, compress=True)


def resolve_mfa_challenge(challenge_token: str) -> User:
    try:
        payload = signing.loads(
            challenge_token, salt=MFA_CHALLENGE_SALT, max_age=MFA_CHALLENGE_MAX_AGE
        )
    except signing.BadSignature:
        raise ApiError(
            "INVALID_CHALLENGE",
            "The verification session has expired. Log in again.",
            400,
        )
    user = User.objects.filter(pk=payload.get("uid")).first()
    if user is None or not user.is_active or user.account_status != User.AccountStatus.ACTIVE:
        raise ApiError("INVALID_CHALLENGE", "The verification session is not valid.", 400)
    if user.get_session_auth_hash()[:16] != payload.get("hash"):
        raise ApiError("INVALID_CHALLENGE", "The verification session is not valid.", 400)
    return user


def complete_login(request, user: User, *, mfa_verified: bool = False) -> None:
    # Development policy: an authenticated participant is immediately usable.
    ensure_participant_access(user)
    django_request = getattr(request, "_request", request)
    if django_request.session.session_key:
        django_request.session.cycle_key()
    django_login(
        django_request,
        user,
        backend="django.contrib.auth.backends.ModelBackend",
    )
    # login() rotates the key when the session already holds another user;
    # cycle again after login so the authenticated session id is always fresh.
    django_request.session.cycle_key()
    now = timezone.now()
    django_request.session["mfa_verified"] = bool(mfa_verified)
    django_request.session["session_started_at"] = now.isoformat()
    django_request.session["last_activity"] = now.isoformat()
    user.last_login_at = now
    user.save(update_fields=["last_login_at"])


def authenticate_password(request, identifier: str, password: str) -> dict:
    """Authenticate with either a username or an email address."""
    from django.db.models import Q

    identifier = (identifier or "").strip().lower()
    ip = _client_ip(request)
    now = timezone.now()

    retry_after = _throttle_remaining(identifier, ip, now)
    if retry_after:
        _record_attempt(identifier, ip, LoginAttempt.Outcome.LOCKED)
        audit.record(
            action_code="auth.login_throttled",
            target_type="account",
            target_id=_identifier_hash(identifier)[:16],
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
        )
        raise ApiError(
            "RATE_LIMITED",
            "Too many failed login attempts. Try again later.",
            429,
            {"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )

    user = User.objects.filter(Q(username=identifier) | Q(email=identifier)).first()
    if user is None:
        check_password(password, _DUMMY_HASH)
        _record_attempt(identifier, ip, LoginAttempt.Outcome.INVALID_CREDENTIALS)
        audit.record(
            action_code="auth.login_failed",
            target_type="account",
            target_id=_identifier_hash(identifier)[:16],
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
        )
        message = (
            "No account exists with that username or email address."
            if development_mode()
            else "Incorrect username, email or password."
        )
        raise ApiError("INVALID_CREDENTIALS", message, 401)

    if not user.check_password(password):
        _record_attempt(identifier, ip, LoginAttempt.Outcome.INVALID_CREDENTIALS)
        audit.record(
            actor=user,
            action_code="auth.login_failed",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
        )
        message = (
            "Incorrect password. Check the password and try again."
            if development_mode()
            else "Incorrect username, email or password."
        )
        raise ApiError("INVALID_CREDENTIALS", message, 401)

    allowed_statuses = (User.AccountStatus.ACTIVE, User.AccountStatus.PENDING_VERIFICATION)
    if not user.is_active or user.account_status not in allowed_statuses:
        _record_attempt(identifier, ip, LoginAttempt.Outcome.INACTIVE)
        audit.record(
            actor=user,
            action_code="auth.login_failed",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
            reason="inactive_account",
        )
        raise ApiError("ACCOUNT_INACTIVE", "This account is not active. Contact the organisers.", 403)

    # Production keeps the mandatory TOTP second factor for administrators.
    # Development mode explicitly exempts administrators from the unconfigured
    # authenticator flow so the local development account can log in directly.
    mfa_exempt = bool(user.is_administrator and development_mode())
    if user.is_administrator and not mfa_exempt:
        _record_attempt(identifier, ip, LoginAttempt.Outcome.MFA_REQUIRED)
        # Do not leave a previous session active while the administrator
        # completes the second factor. The challenge token is independent
        # of the session, so the old session can be discarded safely.
        django_request = getattr(request, "_request", request)
        if django_request.session.session_key:
            django_request.session.flush()
        return {
            "mfa_required": True,
            "enrollment_required": not user.has_confirmed_mfa,
            "challenge_token": _make_mfa_challenge(user),
        }

    with transaction.atomic():
        _record_attempt(identifier, ip, LoginAttempt.Outcome.SUCCESS)
        complete_login(request, user, mfa_verified=mfa_exempt)
        audit.record(
            actor=user,
            action_code="auth.login",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
        )
    return {"mfa_required": False}


def start_mfa_enrollment(challenge_token: str, request=None) -> dict:
    user = resolve_mfa_challenge(challenge_token)
    if user.has_confirmed_mfa:
        raise ApiError("ALREADY_ENROLLED", "MFA is already enrolled for this account.", 409)
    secret = mfa_utils.generate_secret()
    user.mfa_secret_encrypted = mfa_utils.encrypt_secret(secret)
    user.mfa_enabled = False
    user.mfa_confirmed_at = None
    user.save(update_fields=["mfa_secret_encrypted", "mfa_enabled", "mfa_confirmed_at", "updated_at"])
    uri = mfa_utils.provisioning_uri(secret, user.email)
    image = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage)
    buffer = io.BytesIO()
    image.save(buffer)
    svg = buffer.getvalue().decode("utf-8")
    audit.record(
        actor=user,
        action_code="auth.mfa_enrollment_started",
        target_type="user",
        target_id=user.pk,
        request=request,
        outcome=AuditLog.Outcome.SUCCESS,
    )
    return {"secret": secret, "otpauth_uri": uri, "qr_svg": svg}


def confirm_mfa_enrollment(challenge_token: str, code: str, request=None) -> dict:
    user = resolve_mfa_challenge(challenge_token)
    if user.has_confirmed_mfa:
        raise ApiError("ALREADY_ENROLLED", "MFA is already enrolled for this account.", 409)
    retry_after = _mfa_throttle_remaining(user, timezone.now())
    if retry_after:
        _record_attempt(user.email, _client_ip(request), LoginAttempt.Outcome.LOCKED)
        raise ApiError(
            "RATE_LIMITED",
            "Too many failed verification attempts. Try again later.",
            429,
            {"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )
    secret = mfa_utils.decrypt_secret(user.mfa_secret_encrypted)
    if not mfa_utils.verify_totp(secret, code):
        _record_attempt(user.email, _client_ip(request), LoginAttempt.Outcome.MFA_FAILED)
        audit.record(
            actor=user,
            action_code="auth.mfa_failed",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
            reason="enrollment_code",
        )
        raise ApiError("INVALID_MFA_CODE", "The verification code is not valid.", 400)

    plain_codes, hashed_codes = mfa_utils.generate_recovery_codes()
    user.mfa_enabled = True
    user.mfa_confirmed_at = timezone.now()
    user.mfa_recovery_codes = hashed_codes
    user.save(
        update_fields=[
            "mfa_enabled",
            "mfa_confirmed_at",
            "mfa_recovery_codes",
            "updated_at",
        ]
    )
    with transaction.atomic():
        _record_attempt(user.email, _client_ip(request), LoginAttempt.Outcome.SUCCESS)
        complete_login(request, user, mfa_verified=True)
        audit.record(
            actor=user,
            action_code="auth.mfa_enrolled",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
        )
    return {"recovery_codes": plain_codes}


def verify_mfa_login(
    request, challenge_token: str, code: str | None = None, recovery_code: str | None = None
) -> None:
    user = resolve_mfa_challenge(challenge_token)
    if not user.has_confirmed_mfa:
        raise ApiError(
            "MFA_ENROLLMENT_REQUIRED",
            "MFA enrollment must be completed before login.",
            409,
        )
    retry_after = _mfa_throttle_remaining(user, timezone.now())
    if retry_after:
        _record_attempt(user.email, _client_ip(request), LoginAttempt.Outcome.LOCKED)
        raise ApiError(
            "RATE_LIMITED",
            "Too many failed verification attempts. Try again later.",
            429,
            {"retry_after": retry_after},
            headers={"Retry-After": str(retry_after)},
        )
    ok = False
    used_recovery = False
    if recovery_code:
        with transaction.atomic():
            locked_user = User.objects.select_for_update().get(pk=user.pk)
            ok, remaining = mfa_utils.consume_recovery_code(
                recovery_code, locked_user.mfa_recovery_codes
            )
            if ok:
                used_recovery = True
                locked_user.mfa_recovery_codes = remaining
                locked_user.save(update_fields=["mfa_recovery_codes", "updated_at"])
                user.mfa_recovery_codes = remaining
    else:
        secret = mfa_utils.decrypt_secret(user.mfa_secret_encrypted)
        ok = mfa_utils.verify_totp(secret, code or "")

    if not ok:
        _record_attempt(user.email, _client_ip(request), LoginAttempt.Outcome.MFA_FAILED)
        audit.record(
            actor=user,
            action_code="auth.mfa_failed",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
        )
        raise ApiError("INVALID_MFA_CODE", "The verification code is not valid.", 400)

    with transaction.atomic():
        _record_attempt(user.email, _client_ip(request), LoginAttempt.Outcome.SUCCESS)
        complete_login(request, user, mfa_verified=True)
        audit.record(
            actor=user,
            action_code="auth.mfa_recovery_used" if used_recovery else "auth.mfa_verified",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
        )


def logout_user(request) -> None:
    user = request.user
    audit.record(
        actor=user,
        action_code="auth.logout",
        target_type="user",
        target_id=getattr(user, "pk", ""),
        request=request,
        outcome=AuditLog.Outcome.SUCCESS,
    )
    django_logout(getattr(request, "_request", request))


def change_password(request, user: User, current_password: str, new_password: str) -> None:
    if not user.check_password(current_password):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"current_password": ["The current password is not correct."]}},
        )
    if current_password == new_password:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"new_password": ["Choose a password different from the current password."]}},
        )
    _validate_password_or_error(new_password, user, field="new_password")
    with transaction.atomic():
        user.set_password(new_password)
        user.must_change_password = False
        user.save(update_fields=["password", "must_change_password", "updated_at"])
        update_session_auth_hash(getattr(request, "_request", request), user)
        audit.record(
            actor=user,
            action_code="auth.password_change",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
        )
        from apps.notifications import services as notification_services

        notification_services.notify(
            user=user,
            kind="SECURITY",
            category="SECURITY",
            title="Password changed",
            message=(
                "Your account password was changed. If you did not make this change, "
                "contact the competition organisers immediately."
            ),
            action_url="/settings?section=security",
        )


# ---------------------------------------------------------------------------
# Session payload
# ---------------------------------------------------------------------------

def avatar_url_for(user) -> str | None:
    if user is None or not getattr(user, "profile_photo", None):
        return None
    # The photo storage name changes on every upload, so the version query
    # invalidates browser caches after a replace or remove.
    filename = user.profile_photo.name.rsplit("/", 1)[-1]
    version = filename.rsplit(".", 1)[0][-12:]
    return f"/api/v1/auth/avatar/{user.pk}/?v={version}"


def avatar_variant_for(user) -> dict | None:
    """Return the persisted visual variant assigned to an account.

    Existing assignments are never regenerated. A legacy account with no
    assignment is repaired once and saved before its payload is returned.
    """
    if user is None:
        return None
    from apps.accounts import avatars

    variant_id = getattr(user, "avatar_variant", None)
    if not variant_id and getattr(user, "pk", None):
        user.avatar_variant = avatars.pick_available_variant(user_model=type(user))
        user.save(update_fields=["avatar_variant", "updated_at"])
        variant_id = user.avatar_variant
    return avatars.variant_payload(variant_id)


def university_for_display(user, registration=None) -> University | None:
    """Current account university, falling back to the registration record."""
    university = getattr(user, "university", None)
    if university is None and registration is not None:
        university = registration.university
    return university


def university_display_payload(user, registration=None) -> dict | None:
    university = university_for_display(user, registration)
    if university is None:
        return None
    return {"name": university.name, "short_name": university.short_name}


def account_profile_payload(user: User) -> dict:
    university = user.university
    return {
        "id": user.pk,
        "username": user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "full_name": user.full_name,
        "email": user.email,
        "phone_number": user.phone_number,
        "gender": user.gender,
        "gender_label": user.get_gender_display(),
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
        "public_listing_opt_out": user.public_listing_opt_out,
        "account_category": user.effective_category,
        "account_status": user.account_status,
        "university": (
            {"id": university.pk, "name": university.name, "short_name": university.short_name, "is_unlisted": university.is_unlisted}
            if university
            else None
        ),
    }


def update_account_profile(user: User, data: dict, *, request=None) -> dict:
    before = {
        "first_name": user.first_name,
        "last_name": user.last_name,
        "username": user.username,
        "email": user.email,
        "phone_number": user.phone_number,
        "gender": user.gender,
        "university_id": user.university_id,
    }
    updatable = []
    for field in ("first_name", "last_name", "username", "email", "phone_number", "gender"):
        if field in data:
            setattr(user, field, data[field])
            updatable.append(field)
    if "email" in data and _normalize_email(data["email"]) != before["email"]:
        # A changed email address must be verified again before it is treated as confirmed.
        user.email_verified_at = None
        updatable.append("email_verified_at")
    if "first_name" in data or "last_name" in data:
        first = data.get("first_name", user.first_name)
        last = data.get("last_name", user.last_name)
        user.full_name = f"{first} {last}".strip()
        updatable.append("full_name")
    university_provided = "university" in data or "other_university" in data
    if not updatable and not university_provided:
        return account_profile_payload(user)

    def _registration_number_conflict(university: University) -> bool:
        if not user.registration_number_normalized or user.account_category != User.AccountCategory.COMPETITOR:
            return False
        return (
            User.objects.filter(
                university=university,
                registration_number_normalized=user.registration_number_normalized,
                account_category=User.AccountCategory.COMPETITOR,
            )
            .exclude(pk=user.pk)
            .exists()
        )

    try:
        with transaction.atomic():
            if university_provided:
                from apps.registrations.registration_flow import _resolve_university

                resolved, _created = _resolve_university(
                    data.get("university"), data.get("other_university", "")
                )
                if _registration_number_conflict(resolved):
                    raise ApiError(
                        "VALIDATION_ERROR",
                        "Some fields are invalid.",
                        400,
                        {
                            "fields": {
                                "university": [
                                    "This registration number is already registered at that university."
                                ]
                            }
                        },
                    )
                # Only the account profile changes. Registration approval,
                # allocation, and reserved competition slots stay untouched.
                user.university = resolved
                updatable.append("university")
            user.save(update_fields=updatable + ["updated_at"])
    except ApiError:
        raise
    except IntegrityError:
        if "username" in data and User.objects.filter(username__iexact=user.username).exclude(pk=user.pk).exists():
            raise ApiError(
                "VALIDATION_ERROR", "Some fields are invalid.", 400,
                {"fields": {"username": ["Username is already taken."]}},
            )
        if "email" in data and User.objects.filter(email=user.email).exclude(pk=user.pk).exists():
            raise ApiError(
                "VALIDATION_ERROR", "Some fields are invalid.", 400,
                {"fields": {"email": ["An account with this email address already exists."]}},
            )
        if university_provided and _registration_number_conflict(user.university):
            raise ApiError(
                "VALIDATION_ERROR", "Some fields are invalid.", 400,
                {"fields": {"university": ["This registration number is already registered at that university."]}},
            )
        raise ApiError("PROFILE_UPDATE_FAILED", "Your profile could not be saved. Try again.", 409)
    audit.record(
        actor=user,
        action_code="account.profile_updated",
        target_type="user",
        target_id=user.pk,
        request=request,
        before=before,
        after={
            "first_name": user.first_name,
            "last_name": user.last_name,
            "username": user.username,
            "email": user.email,
            "phone_number": user.phone_number,
            "gender": user.gender,
            "university_id": user.university_id,
        },
    )
    if before.get("email") != user.email or before.get("username") != user.username:
        from apps.notifications import services as notification_services

        notification_services.notify(
            user=user,
            kind="ACCOUNT",
            category="ACCOUNT",
            title="Account details updated",
            message=(
                "Your sign-in email or username was updated. If you did not make this change, "
                "contact the competition organisers immediately."
            ),
            action_url="/settings?section=account",
        )
    return account_profile_payload(user)


def _detect_image_extension(content: bytes) -> tuple[str, str] | None:
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png", "image/png"
    if content.startswith(b"\xff\xd8\xff"):
        return ".jpg", "image/jpeg"
    if len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp", "image/webp"
    return None


PROFILE_PHOTO_MAX_BYTES = 2 * 1024 * 1024
AVATAR_CONTENT_TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}


def save_profile_photo(user: User, upload, *, request=None) -> dict:
    if upload is None:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"profile_photo": ["Choose an image to upload."]}})
    content = upload.read(PROFILE_PHOTO_MAX_BYTES + 1)
    if len(content) > PROFILE_PHOTO_MAX_BYTES:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"profile_photo": ["The image must be 2 MB or smaller."]}})
    detected = _detect_image_extension(content)
    if detected is None:
        raise ApiError("VALIDATION_ERROR", "Some fields are invalid.", 400, {"fields": {"profile_photo": ["Upload a JPEG, PNG or WebP image."]}})
    ext, _content_type = detected
    old_name = user.profile_photo.name if user.profile_photo else ""
    user.profile_photo.save(f"profile-{user.pk}-{uuid.uuid4().hex}{ext}", ContentFile(content), save=False)
    user.save(update_fields=["profile_photo", "updated_at"])
    if old_name and old_name != user.profile_photo.name:
        try:
            user.profile_photo.storage.delete(old_name)
        except OSError:
            pass
    audit.record(
        actor=user,
        action_code="account.profile_photo_updated",
        target_type="user",
        target_id=user.pk,
        request=request,
        after={"photo_updated": True},
    )
    return account_profile_payload(user)


def remove_profile_photo(user: User, *, request=None) -> dict:
    if user.profile_photo:
        old_name = user.profile_photo.name
        user.profile_photo.delete(save=False)
        user.profile_photo = ""
        user.save(update_fields=["profile_photo", "updated_at"])
        audit.record(
            actor=user,
            action_code="account.profile_photo_removed",
            target_type="user",
            target_id=user.pk,
            request=request,
            after={"photo_removed": True, "previous_name": old_name[-80:]},
        )
    return account_profile_payload(user)


def _public_event():
    return (
        Event.objects.exclude(state__in=[Event.State.DRAFT, Event.State.ARCHIVED])
        .order_by("-starts_at", "-id")
        .first()
    )


def _public_display_name(user: User) -> str:
    return user.full_name or f"{user.first_name} {user.last_name}".strip() or user.username


def _public_participation_label(user: User) -> str:
    return "Attendee" if user.account_category == User.AccountCategory.GUEST else "Competitor"


def _participant_search_row(user: User, registration, standings_by_username: dict) -> dict:
    standing = standings_by_username.get(user.username)
    return {
        "username": user.username,
        "full_name": _public_display_name(user),
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
        "university": university_display_payload(user, registration),
        "participation_category": _public_participation_label(user),
        "rank": standing["rank"] if standing else None,
        "points": standing["points"] if standing else None,
        "solves": standing["solves"] if standing else None,
    }


def search_participants(query: str, *, limit: int = 12) -> list[dict]:
    """Public participant lookup. Never returns email, phone or admin accounts.

    Development mode searches active participant accounts directly so newly
    created competitors/guests are discoverable before approval or email
    verification. Production requires an approved registration for the event.
    """
    from django.db.models import Q

    from apps.registrations.models import Registration
    from apps.scoring import services as scoring_services

    term = (query or "").strip().lstrip("@")
    event = _public_event()
    if not term or event is None:
        return []
    standings = scoring_services.leaderboard(event, public=True)
    by_username = {row["username"]: row for row in standings}
    results: list[dict] = []
    seen: set[int] = set()

    if development_mode():
        users = (
            User.objects.filter(
                account_category__in=[User.AccountCategory.COMPETITOR, User.AccountCategory.GUEST],
                account_status__in=active_account_statuses(),
                is_active=True,
                public_listing_opt_out=False,
            )
            .exclude(account_category=User.AccountCategory.ADMINISTRATOR)
            .filter(
                Q(username__icontains=term)
                | Q(full_name__icontains=term)
                | Q(first_name__icontains=term)
                | Q(last_name__icontains=term)
                | Q(university__name__icontains=term)
                | Q(university__short_name__icontains=term)
                | Q(event_registrations__event=event, event_registrations__university__name__icontains=term)
                | Q(event_registrations__event=event, event_registrations__university__short_name__icontains=term)
            )
            .select_related("university")
            .distinct()
            .order_by("username", "id")[:limit]
        )
        regs_by_user = {}
        for reg in (
            Registration.objects.filter(event=event, user_id__in=[user.pk for user in users])
            .select_related("university")
            .order_by("id")
        ):
            regs_by_user.setdefault(reg.user_id, reg)
        for user in users:
            if user.pk in seen:
                continue
            seen.add(user.pk)
            results.append(_participant_search_row(user, regs_by_user.get(user.pk), by_username))
        return results

    regs = (
        Registration.objects.filter(
            event=event,
            status__in=approved_registration_statuses(),
            user__account_status__in=active_account_statuses(),
            user__is_active=True,
            user__public_listing_opt_out=False,
        )
        .exclude(user__account_category=User.AccountCategory.ADMINISTRATOR)
        .select_related("user", "user__university", "university")
        .filter(
            Q(user__username__icontains=term)
            | Q(user__full_name__icontains=term)
            | Q(user__first_name__icontains=term)
            | Q(user__last_name__icontains=term)
            | Q(user__university__name__icontains=term)
            | Q(user__university__short_name__icontains=term)
            | Q(university__name__icontains=term)
            | Q(university__short_name__icontains=term)
        )
        .order_by("user__username", "id")
    )
    for reg in regs:
        if reg.user_id in seen:
            continue
        seen.add(reg.user_id)
        results.append(_participant_search_row(reg.user, reg, by_username))
        if len(results) >= limit:
            break
    return results


def public_participant_profile(username: str) -> dict:
    """Public profile with only public fields and optional public standing."""
    from django.utils import timezone as _tz

    from apps.registrations.models import Registration
    from apps.scoring import services as scoring_services

    cleaned = (username or "").strip().lstrip("@")
    event = _public_event()
    if not cleaned or event is None:
        raise ApiError("NOT_FOUND", "Participant not found.", 404)
    user = None
    reg = None
    if development_mode():
        user = (
            User.objects.filter(
                username__iexact=cleaned,
                account_category__in=[User.AccountCategory.COMPETITOR, User.AccountCategory.GUEST],
                account_status__in=active_account_statuses(),
                is_active=True,
                public_listing_opt_out=False,
            )
            .exclude(account_category=User.AccountCategory.ADMINISTRATOR)
            .select_related("university")
            .order_by("id")
            .first()
        )
        if user is not None:
            reg = (
                Registration.objects.filter(event=event, user=user)
                .select_related("university")
                .order_by("id")
                .first()
            )
    else:
        reg = (
            Registration.objects.filter(
                event=event,
                status__in=approved_registration_statuses(),
                user__username__iexact=cleaned,
                user__account_status__in=active_account_statuses(),
                user__is_active=True,
                user__public_listing_opt_out=False,
            )
            .exclude(user__account_category=User.AccountCategory.ADMINISTRATOR)
            .select_related("user", "user__university", "university")
            .order_by("id")
            .first()
        )
        if reg is not None:
            user = reg.user
    if user is None:
        raise ApiError("NOT_FOUND", "Participant not found.", 404)
    from apps.progression import services as progression_services
    from apps.submissions.models import Solve, Submission

    standing = None
    frozen = bool(event.scoreboard_freeze_enabled and event.results_published_at is None)
    if not frozen:
        rows = scoring_services.leaderboard(event, public=True)
        found = next((row for row in rows if row["username"] == user.username), None)
        if found:
            standing = {
                "rank": found["rank"],
                "points": found["points"],
                "solves": found["solves"],
                "first_bloods": found.get("first_bloods", 0),
            }
    solves = list(
        Solve.objects.filter(event=event, user=user)
        .select_related("challenge")
        .order_by("solved_at", "id")
    )
    flags_submitted = Submission.objects.filter(event=event, user=user).count()
    first_bloods = sum(1 for solve in solves if solve.is_first_blood)
    progression = progression_services.progression_payload(event.pk, user.pk)
    return {
        "username": user.username,
        "full_name": _public_display_name(user),
        "avatar_url": avatar_url_for(user),
        "avatar_variant": avatar_variant_for(user),
        "university": university_display_payload(user, reg),
        "participation_category": _public_participation_label(user),
        "event": {"name": event.name, "slug": event.slug},
        "standing": standing,
        "progression": progression,
        "competition": {
            "position": standing["rank"] if standing else None,
            "points": standing["points"] if standing else None,
            "solved": standing["solves"] if standing else len(solves),
            "flags_submitted": flags_submitted,
            "first_bloods": first_bloods,
            "frozen": frozen,
        },
        "first_blood_achievements": progression_services.first_blood_achievements(
            event_id=event.pk, user_id=user.pk
        ),
        "achievement_history": progression_services.achievement_history(
            event_id=event.pk, user_id=user.pk
        ),
        "profile_listed": True,
        "generated_at": _tz.now().isoformat(),
    }


def session_payload(user: User, request=None) -> dict:
    ensure_participant_access(user)
    university = user.university
    return {
        "user": {
            "id": user.pk,
            "username": user.username,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "full_name": user.full_name,
            "phone_number": user.phone_number,
            "gender": user.gender,
            "avatar_url": avatar_url_for(user),
            "avatar_variant": avatar_variant_for(user),
            "display_name": user.username or user.full_name,
            "account_category": user.effective_category,
            "account_status": user.account_status,
            "public_listing_opt_out": user.public_listing_opt_out,
        },
        "university": (
            {"id": university.pk, "name": university.name, "short_name": university.short_name}
            if university
            else None
        ),
        "registration_number": user.registration_number if user.account_category == User.AccountCategory.COMPETITOR else "",
        "development_mode": development_mode(),
        "is_administrator": user.is_administrator,
        "permissions": user.get_permission_codes() if user.is_administrator else [],
        "mfa_enabled": user.mfa_enabled,
        "mfa_verified": bool(getattr(request, "session", {}).get("mfa_verified", False)) if request is not None else False,
        "must_change_password": bool(user.must_change_password),
        "roles": sorted(user._active_role_names()) if user.is_administrator else [],
    }


# ---------------------------------------------------------------------------
# Administrator roles and permissions (D-10)
# ---------------------------------------------------------------------------

def _require_admin_manager(actor: User) -> None:
    if actor is None or not actor.is_authenticated or not actor.has_permission(PermissionCode.ADMIN_MANAGE):
        raise ApiError("FORBIDDEN", "Only a Super Administrator can manage roles.", 403)
    if not actor.has_confirmed_mfa and not development_mode():
        raise ApiError("MFA_REQUIRED", "MFA is mandatory for administrators.", 403)
    if actor.must_change_password:
        raise ApiError(
            "PASSWORD_CHANGE_REQUIRED",
            "Change your temporary password before continuing.",
            403,
        )


@transaction.atomic
def grant_access(
    actor: User,
    target_user_id: int,
    *,
    role: str | None = None,
    permission_code: str | None = None,
    reason: str = "",
    request=None,
) -> User:
    _require_admin_manager(actor)
    if role and permission_code:
        raise ApiError("VALIDATION_ERROR", "Provide either a role or a permission code, not both.", 400)
    if not role and not permission_code:
        raise ApiError("VALIDATION_ERROR", "Provide a role or a permission code.", 400)
    target = User.objects.filter(pk=target_user_id).first()
    if target is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    if target.pk == actor.pk:
        raise ApiError("SELF_GRANT", "You cannot grant yourself an administrative role or permission.", 403)

    if role:
        if role not in ROLE_BUNDLES:
            raise ApiError("VALIDATION_ERROR", "Unknown role bundle.", 400, {"fields": {"role": ["Unknown role bundle."]}})
        existing = RoleAssignment.objects.filter(user=target, role=role, revoked_at__isnull=True).first()
        if existing:
            return target
        assignment = RoleAssignment.objects.create(
            user=target, role=role, granted_by=actor, reason=reason.strip()[:255]
        )
        audit.record(
            actor=actor,
            action_code="admin.role_assigned",
            target_type="user",
            target_id=target.pk,
            reason=reason,
            request=request,
            after={"role": role, "assignment_id": assignment.pk, "permissions": sorted(str(c) for c in ROLE_BUNDLES[role])},
        )
    else:
        if permission_code not in ALL_PERMISSION_CODES:
            raise ApiError("VALIDATION_ERROR", "Unknown permission code.", 400, {"fields": {"permission_code": ["Unknown permission code."]}})
        if permission_code == PermissionCode.ADMIN_MANAGE:
            raise ApiError(
                "VALIDATION_ERROR",
                "Assign the Super Administrator role to grant admin.manage.",
                400,
                {"fields": {"permission_code": ["Use the Super Administrator role for admin.manage."]}},
            )
        existing = PermissionGrant.objects.filter(
            user=target, permission_code=permission_code, revoked_at__isnull=True
        ).first()
        if existing:
            return target
        grant = PermissionGrant.objects.create(
            user=target, permission_code=permission_code, granted_by=actor, reason=reason.strip()[:255]
        )
        audit.record(
            actor=actor,
            action_code="admin.permission_granted",
            target_type="user",
            target_id=target.pk,
            reason=reason,
            request=request,
            after={"permission_code": permission_code, "grant_id": grant.pk},
        )

    target.clear_permission_cache()
    return target


@transaction.atomic
def revoke_access(
    actor: User,
    target_user_id: int,
    *,
    role: str | None = None,
    permission_code: str | None = None,
    reason: str = "",
    request=None,
) -> User:
    _require_admin_manager(actor)
    if bool(role) == bool(permission_code):
        raise ApiError("VALIDATION_ERROR", "Provide either a role or a permission code.", 400)
    target = User.objects.filter(pk=target_user_id).first()
    if target is None:
        raise ApiError("NOT_FOUND", "User not found.", 404)
    now = timezone.now()
    if role:
        assignment = RoleAssignment.objects.filter(user=target, role=role, revoked_at__isnull=True).first()
        if assignment is None:
            raise ApiError("NOT_FOUND", "Active role assignment not found.", 404)
        assignment.revoked_at = now
        assignment.revoked_by = actor
        assignment.save(update_fields=["revoked_at", "revoked_by"])
        audit.record(
            actor=actor,
            action_code="admin.role_revoked",
            target_type="user",
            target_id=target.pk,
            reason=reason,
            request=request,
            before={"role": role, "assignment_id": assignment.pk},
            after={"role": role, "revoked_at": now.isoformat()},
        )
    else:
        grant = PermissionGrant.objects.filter(
            user=target, permission_code=permission_code, revoked_at__isnull=True
        ).first()
        if grant is None:
            raise ApiError("NOT_FOUND", "Active permission grant not found.", 404)
        grant.revoked_at = now
        grant.revoked_by = actor
        grant.save(update_fields=["revoked_at", "revoked_by"])
        audit.record(
            actor=actor,
            action_code="admin.permission_revoked",
            target_type="user",
            target_id=target.pk,
            reason=reason,
            request=request,
            before={"permission_code": permission_code, "grant_id": grant.pk},
            after={"permission_code": permission_code, "revoked_at": now.isoformat()},
        )
    target.clear_permission_cache()
    return target


def admin_overview_payload() -> dict:
    return {
        "users_total": User.objects.count(),
        "competitors": User.objects.filter(account_category=User.AccountCategory.COMPETITOR, is_active=True).count(),
        "guests": User.objects.filter(account_category=User.AccountCategory.GUEST, is_active=True).count(),
        "active_role_assignments": RoleAssignment.objects.filter(revoked_at__isnull=True).count(),
        "active_permission_grants": PermissionGrant.objects.filter(revoked_at__isnull=True).count(),
        "events": Event.objects.count(),
        "universities": University.objects.filter(active=True).count(),
        "challenges": __import__("apps.challenges.models", fromlist=["Challenge"]).Challenge.objects.count(),
        "announcements": __import__("apps.announcements.models", fromlist=["Announcement"]).Announcement.objects.filter(status="PUBLISHED").count(),
        "tickets_checked_in": __import__("apps.tickets.models", fromlist=["Ticket"]).Ticket.objects.filter(status="CHECKED_IN").count(),
    }
