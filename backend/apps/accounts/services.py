"""Account, authentication, MFA and administrator-permission services.

All rules live here; views and serializers only translate HTTP.
"""

import io
import logging
import secrets
import uuid
from datetime import timedelta
from urllib.parse import quote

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

from apps.accounts import emails as account_emails
from apps.accounts import mfa as mfa_utils
from apps.accounts.models import (
    EmailVerificationToken,
    LoginAttempt,
    PasswordResetToken,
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

    if getattr(settings, "REQUIRE_EMAIL_VERIFICATION", False) and not user.email_verified_at:
        _record_attempt(identifier, ip, LoginAttempt.Outcome.INACTIVE)
        audit.record(
            actor=user,
            action_code="auth.login_failed",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
            reason="email_unverified",
        )
        raise ApiError(
            "EMAIL_NOT_VERIFIED",
            "Verify your email address before logging in.",
            403,
        )

    # Administrator login uses the same username/password session flow as every
    # other account. MFA is not a login requirement.
    with transaction.atomic():
        _record_attempt(identifier, ip, LoginAttempt.Outcome.SUCCESS)
        complete_login(request, user, mfa_verified=True)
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
    _notify_security(
        user=user,
        title="Multi-factor authentication enabled",
        message=(
            "Multi-factor authentication was enabled on your administrator account. "
            "If you did not make this change, contact the competition organisers immediately."
        ),
        email_subject="MFA enabled on your KIUT Cyber Competition account",
        email_body=(
            "Multi-factor authentication was enabled on your administrator account. "
            "If you did not make this change, contact the competition organisers immediately."
        ),
        request=request,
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
    if used_recovery:
        _notify_security(
            user=user,
            title="MFA recovery code used",
            message=(
                "A recovery code was used to sign in to your administrator account. "
                "If this was not you, contact the competition organisers immediately."
            ),
            email_subject="MFA recovery code used",
            email_body=(
                "A recovery code was used to sign in to your administrator account. "
                "If this was not you, contact the competition organisers immediately."
            ),
            request=request,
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
        django_request = getattr(request, "_request", request)
        update_session_auth_hash(django_request, user)
        current_key = getattr(getattr(django_request, "session", None), "session_key", None)
        revoked = revoke_user_sessions(user, except_session_key=current_key)
        audit.record(
            actor=user,
            action_code="auth.password_change",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
            after={"other_sessions_revoked": revoked},
        )
        _notify_security(
            user=user,
            title="Password changed",
            message=(
                "Your account password was changed. If you did not make this change, "
                "contact the competition organisers immediately."
            ),
            email_subject="Your KIUT Cyber Competition password was changed",
            email_body=(
                "Your account password was changed and other signed-in sessions were revoked. "
                "If you did not make this change, contact the competition organisers immediately."
            ),
            request=request,
        )


# ---------------------------------------------------------------------------
# Security email notifications and session revocation
# ---------------------------------------------------------------------------

def _notify_security(
    *,
    user: User,
    title: str,
    message: str,
    email_subject: str,
    email_body: str,
    request=None,
) -> None:
    """Create an in-app security notice and send the matching email safely."""
    from apps.notifications import services as notification_services

    notification_services.notify(
        user=user,
        kind="SECURITY",
        category="SECURITY",
        title=title,
        message=message,
        action_url="/settings?section=security",
    )
    account_emails.send_security_email(
        to_email=user.email,
        subject=email_subject,
        message=f"Hello {user.full_name or user.username},\n\n{email_body}\n\nKIUT Cyber Competition",
    )


def _request_session_key(request) -> str | None:
    if request is None:
        return None
    django_request = getattr(request, "_request", request)
    session = getattr(django_request, "session", None)
    return getattr(session, "session_key", None)


def revoke_user_sessions(user: User, *, except_session_key: str | None = None) -> int:
    """Delete every active server-side session for a user except an optional current one."""
    from django.contrib.sessions.models import Session

    removed = 0
    sessions = list(Session.objects.filter(expire_date__gte=timezone.now()))
    for session in sessions:
        if except_session_key and session.session_key == except_session_key:
            continue
        try:
            data = session.get_decoded()
        except Exception:  # noqa: BLE001 - corrupt session rows can be removed safely
            continue
        if str(data.get("_auth_user_id")) == str(user.pk):
            session.delete()
            removed += 1
    return removed


def _revoke_for_permission_change(target: User, request) -> int:
    except_key = _request_session_key(request)
    return revoke_user_sessions(target, except_session_key=except_key)


# ---------------------------------------------------------------------------
# Password recovery, email verification and account deactivation
# ---------------------------------------------------------------------------

PASSWORD_RESET_GENERIC_MESSAGE = (
    "If an account matches those details, we sent password reset instructions to its email address."
)
EMAIL_VERIFICATION_GENERIC_MESSAGE = (
    "If your email address needs verification, we sent a new verification link."
)


def _token_hash(token: str) -> str:
    return audit.hash_identifier("account-token:" + (token or "").strip())


def _frontend_token_link(path: str, token: str) -> str:
    base = getattr(settings, "FRONTEND_BASE_URL", "http://127.0.0.1:5173").rstrip("/")
    return f"{base}{path}?token={quote(token, safe='')}"


def _password_reset_email_body(user: User, link: str) -> str:
    minutes = max(1, int(settings.PASSWORD_RESET_TIMEOUT_SECONDS) // 60)
    return (
        f"Hello {user.full_name or user.username},\n\n"
        "We received a request to reset the password for your KIUT Cyber Competition account.\n"
        f"Use this link within {minutes} minutes:\n{link}\n\n"
        "If you did not ask for a password reset, ignore this email. Your password has not changed.\n\n"
        "KIUT Cyber Competition"
    )


def _verification_email_body(user: User, link: str) -> str:
    hours = max(1, int(settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS) // 3600)
    return (
        f"Hello {user.full_name or user.username},\n\n"
        "Confirm this email address for your KIUT Cyber Competition account:\n"
        f"{link}\n\n"
        f"This link expires in {hours} hour(s) and can be used once.\n\n"
        "KIUT Cyber Competition"
    )


def request_password_reset(identifier: str, request=None) -> str:
    """Start password recovery with a single-use hashed token and generic response."""
    from django.db.models import Q

    cleaned = (identifier or "").strip().lower()
    now = timezone.now()
    user = None
    if cleaned:
        user = (
            User.objects.filter(Q(email__iexact=cleaned) | Q(username__iexact=cleaned))
            .filter(is_active=True, account_status__in=[User.AccountStatus.ACTIVE, User.AccountStatus.PENDING_VERIFICATION])
            .first()
        )
    if user is None:
        audit.record(
            action_code="auth.password_reset_requested",
            target_type="account",
            target_id=_identifier_hash(cleaned)[:16],
            request=request,
            outcome=AuditLog.Outcome.REFUSED,
            reason="no_matching_active_account",
        )
        return PASSWORD_RESET_GENERIC_MESSAGE

    cooldown = timedelta(seconds=settings.PASSWORD_RESET_RESEND_COOLDOWN_SECONDS)
    latest = PasswordResetToken.objects.filter(user=user, used_at__isnull=True).order_by("-created_at").first()
    if latest is not None and latest.created_at and now - latest.created_at < cooldown:
        return PASSWORD_RESET_GENERIC_MESSAGE

    token = secrets.token_urlsafe(32)
    PasswordResetToken.objects.filter(user=user, used_at__isnull=True).update(used_at=now)
    record = PasswordResetToken.objects.create(
        user=user,
        token_hash=_token_hash(token),
        expires_at=now + timedelta(seconds=settings.PASSWORD_RESET_TIMEOUT_SECONDS),
    )
    link = _frontend_token_link("/reset-password", token)
    sent = account_emails.send_security_email(
        to_email=user.email,
        subject="Reset your KIUT Cyber Competition password",
        message=_password_reset_email_body(user, link),
    )
    if not sent:
        record.used_at = now
        record.save(update_fields=["used_at"])
    audit.record(
        actor=None,
        action_code="auth.password_reset_requested",
        target_type="user",
        target_id=user.pk,
        request=request,
        outcome=AuditLog.Outcome.SUCCESS if sent else AuditLog.Outcome.FAILED,
        after={"email_sent": sent},
    )
    return PASSWORD_RESET_GENERIC_MESSAGE


def reset_password(request, token: str, new_password: str) -> None:
    """Consume a single-use reset token and set a new password."""
    cleaned_token = (token or "").strip()
    if not cleaned_token or len(cleaned_token) > 512:
        raise ApiError(
            "INVALID_RESET_TOKEN",
            "This password reset link is invalid or has expired. Request a new link.",
            400,
        )
    now = timezone.now()
    record = (
        PasswordResetToken.objects.select_related("user")
        .filter(token_hash=_token_hash(cleaned_token))
        .first()
    )
    if (
        record is None
        or record.used_at is not None
        or record.expires_at <= now
        or not record.user.is_active
        or record.user.account_status not in (User.AccountStatus.ACTIVE, User.AccountStatus.PENDING_VERIFICATION)
    ):
        raise ApiError(
            "INVALID_RESET_TOKEN",
            "This password reset link is invalid or has expired. Request a new link.",
            400,
        )
    _validate_password_or_error(new_password, record.user, field="new_password")

    with transaction.atomic():
        locked = (
            PasswordResetToken.objects.select_for_update()
            .select_related("user")
            .get(pk=record.pk)
        )
        if locked.used_at is not None or locked.expires_at <= now:
            raise ApiError(
                "INVALID_RESET_TOKEN",
                "This password reset link is invalid or has expired. Request a new link.",
                400,
            )
        user = User.objects.select_for_update().get(pk=locked.user_id)
        if not user.is_active or user.account_status not in (
            User.AccountStatus.ACTIVE,
            User.AccountStatus.PENDING_VERIFICATION,
        ):
            raise ApiError(
                "INVALID_RESET_TOKEN",
                "This password reset link is invalid or has expired. Request a new link.",
                400,
            )
        user.set_password(new_password)
        user.must_change_password = False
        user.save(update_fields=["password", "must_change_password", "updated_at"])
        locked.used_at = now
        locked.save(update_fields=["used_at"])
        PasswordResetToken.objects.filter(user=user, used_at__isnull=True).exclude(pk=locked.pk).update(used_at=now)
        revoked = revoke_user_sessions(user)
        audit.record(
            actor=user,
            action_code="auth.password_reset",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
            after={"sessions_revoked": revoked},
        )
    _notify_security(
        user=user,
        title="Password reset completed",
        message=(
            "Your password was reset and all previous sessions were signed out. "
            "If you did not make this change, contact the competition organisers immediately."
        ),
        email_subject="Your KIUT Cyber Competition password was reset",
        email_body=(
            "Your password was reset and all previous sessions were signed out. "
            "If you did not make this change, contact the competition organisers immediately."
        ),
        request=request,
    )


def issue_email_verification(
    user: User,
    request=None,
    *,
    raise_on_failure: bool = False,
    force: bool = False,
) -> dict:
    """Create or resend a single-use email ownership verification link."""
    if user.email_verified_at is not None:
        return {"sent": False, "already_verified": True}
    now = timezone.now()
    cooldown = timedelta(seconds=settings.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS)
    latest = (
        EmailVerificationToken.objects.filter(
            user=user, purpose=EmailVerificationToken.Purpose.VERIFY, used_at__isnull=True
        )
        .order_by("-created_at")
        .first()
    )
    if not force and latest is not None and latest.created_at and now - latest.created_at < cooldown:
        return {"sent": False, "cooldown": True, "already_verified": False}

    token = secrets.token_urlsafe(32)
    EmailVerificationToken.objects.filter(
        user=user, purpose=EmailVerificationToken.Purpose.VERIFY, used_at__isnull=True
    ).update(used_at=now)
    record = EmailVerificationToken.objects.create(
        user=user,
        email=user.email,
        purpose=EmailVerificationToken.Purpose.VERIFY,
        token_hash=_token_hash(token),
        expires_at=now + timedelta(seconds=settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS),
    )
    link = _frontend_token_link("/verify-email", token)
    sent = account_emails.send_security_email(
        to_email=user.email,
        subject="Verify your KIUT Cyber Competition email address",
        message=_verification_email_body(user, link),
    )
    if not sent:
        record.used_at = now
        record.save(update_fields=["used_at"])
        if raise_on_failure:
            raise ApiError(
                "EMAIL_DELIVERY_FAILED",
                "We could not send the verification email. Try again later.",
                503,
            )
    audit.record(
        actor=user,
        action_code="account.email_verification_requested",
        target_type="user",
        target_id=user.pk,
        request=request,
        outcome=AuditLog.Outcome.SUCCESS if sent else AuditLog.Outcome.FAILED,
        after={"email_sent": sent},
    )
    return {"sent": sent, "already_verified": False}


def resend_email_verification(user: User, request=None) -> str:
    if user.email_verified_at is not None:
        raise ApiError("EMAIL_ALREADY_VERIFIED", "This email address is already verified.", 400)
    issue_email_verification(user, request=request, raise_on_failure=True)
    return EMAIL_VERIFICATION_GENERIC_MESSAGE


def request_email_change(user: User, current_password: str, new_email: str, request=None) -> dict:
    """Start an email change: reauthenticate, verify the new address, notify the old one."""
    normalized = _normalize_email(new_email)
    if not user.check_password(current_password or ""):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"current_password": ["The current password is not correct."]}},
        )
    if normalized == _normalize_email(user.email):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"email": ["This is already your email address."]}},
        )
    if User.objects.filter(email__iexact=normalized).exclude(pk=user.pk).exists():
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"email": ["An account with this email address already exists."]}},
        )

    now = timezone.now()
    cooldown = timedelta(seconds=settings.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS)
    latest = (
        EmailVerificationToken.objects.filter(
            user=user,
            purpose=EmailVerificationToken.Purpose.CHANGE,
            email__iexact=normalized,
            used_at__isnull=True,
        )
        .order_by("-created_at")
        .first()
    )
    if latest is not None and latest.created_at and now - latest.created_at < cooldown:
        return {"pending_email": normalized, "sent": False, "message": "Email change verification is already pending."}

    token = secrets.token_urlsafe(32)
    EmailVerificationToken.objects.filter(
        user=user, purpose=EmailVerificationToken.Purpose.CHANGE, used_at__isnull=True
    ).update(used_at=now)
    record = EmailVerificationToken.objects.create(
        user=user,
        email=normalized,
        purpose=EmailVerificationToken.Purpose.CHANGE,
        token_hash=_token_hash(token),
        expires_at=now + timedelta(seconds=settings.EMAIL_VERIFICATION_TIMEOUT_SECONDS),
    )
    link = _frontend_token_link("/verify-email", token)
    sent = account_emails.send_security_email(
        to_email=normalized,
        subject="Verify your new KIUT Cyber Competition email address",
        message=_verification_email_body(user, link),
    )
    if not sent:
        record.used_at = now
        record.save(update_fields=["used_at"])
        raise ApiError(
            "EMAIL_DELIVERY_FAILED",
            "We could not send the verification email. Try again later.",
            503,
        )
    account_emails.send_security_email(
        to_email=user.email,
        subject="Email change requested for your KIUT Cyber Competition account",
        message=(
            f"Hello {user.full_name or user.username},\n\n"
            f"A request was made to change your account email address to {normalized}.\n"
            "Your current address stays active until the new address is verified.\n"
            "If you did not request this, change your password and contact the competition organisers immediately.\n\n"
            "KIUT Cyber Competition"
        ),
    )
    audit.record(
        actor=user,
        action_code="account.email_change_requested",
        target_type="user",
        target_id=user.pk,
        request=request,
        outcome=AuditLog.Outcome.SUCCESS,
        after={"new_email_domain": normalized.rsplit("@", 1)[-1]},
    )
    return {"pending_email": normalized, "sent": True, "message": "Verification email sent to the new address."}


def verify_email_token(request, token: str) -> dict:
    cleaned_token = (token or "").strip()
    if not cleaned_token or len(cleaned_token) > 512:
        raise ApiError(
            "INVALID_VERIFICATION_TOKEN",
            "This verification link is invalid or has expired. Request a new link.",
            400,
        )
    now = timezone.now()
    record = (
        EmailVerificationToken.objects.select_related("user")
        .filter(token_hash=_token_hash(cleaned_token))
        .first()
    )
    if record is None or record.used_at is not None or record.expires_at <= now:
        raise ApiError(
            "INVALID_VERIFICATION_TOKEN",
            "This verification link is invalid or has expired. Request a new link.",
            400,
        )

    with transaction.atomic():
        locked = (
            EmailVerificationToken.objects.select_for_update()
            .select_related("user")
            .get(pk=record.pk)
        )
        if locked.used_at is not None or locked.expires_at <= now:
            raise ApiError(
                "INVALID_VERIFICATION_TOKEN",
                "This verification link is invalid or has expired. Request a new link.",
                400,
            )
        user = User.objects.select_for_update().get(pk=locked.user_id)
        if not user.is_active or user.account_status not in (
            User.AccountStatus.ACTIVE,
            User.AccountStatus.PENDING_VERIFICATION,
        ):
            raise ApiError(
                "INVALID_VERIFICATION_TOKEN",
                "This verification link is invalid or has expired. Request a new link.",
                400,
            )
        if locked.purpose == EmailVerificationToken.Purpose.VERIFY:
            if _normalize_email(locked.email) != _normalize_email(user.email):
                raise ApiError(
                    "INVALID_VERIFICATION_TOKEN",
                    "This verification link does not match your current email address.",
                    400,
                )
            if user.email_verified_at is None:
                user.email_verified_at = now
                user.save(update_fields=["email_verified_at", "updated_at"])
            locked.used_at = now
            locked.save(update_fields=["used_at"])
            audit.record(
                actor=user,
                action_code="account.email_verified",
                target_type="user",
                target_id=user.pk,
                request=request,
                outcome=AuditLog.Outcome.SUCCESS,
                after={"email_verified": True},
            )
            _notify_security(
                user=user,
                title="Email address verified",
                message="Your email address is now verified.",
                email_subject="Your KIUT Cyber Competition email address is verified",
                email_body="Your email address is now verified.",
                request=request,
            )
            return {
                "email": user.email,
                "email_verified": True,
                "message": "Your email address is verified.",
            }

        new_email = _normalize_email(locked.email)
        if User.objects.filter(email__iexact=new_email).exclude(pk=user.pk).exists():
            raise ApiError(
                "EMAIL_ACCOUNT_EXISTS",
                "An account with this email address already exists.",
                409,
            )
        old_domain = old_email_domain = _normalize_email(user.email).rsplit("@", 1)[-1]
        user.email = new_email
        user.email_verified_at = now
        user.save(update_fields=["email", "email_verified_at", "updated_at"])
        locked.used_at = now
        locked.save(update_fields=["used_at"])
        EmailVerificationToken.objects.filter(
            user=user, purpose=EmailVerificationToken.Purpose.CHANGE, used_at__isnull=True
        ).exclude(pk=locked.pk).update(used_at=now)
        audit.record(
            actor=user,
            action_code="account.email_changed",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
            before={"email_domain": old_domain},
            after={"email_domain": new_email.rsplit("@", 1)[-1]},
        )
        _notify_security(
            user=user,
            title="Email address changed",
            message="Your account email address was changed and verified.",
            email_subject="Your KIUT Cyber Competition email address was changed",
            email_body="Your account email address was changed and verified.",
            request=request,
        )
        return {
            "email": user.email,
            "email_verified": True,
            "message": "Your email address was verified and updated.",
        }


def deactivate_account(request, user: User, current_password: str, confirm: bool) -> None:
    if not confirm:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"confirm": ["Confirm that you want to deactivate your account."]}},
        )
    if not user.check_password(current_password or ""):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"current_password": ["The current password is not correct."]}},
        )
    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=user.pk)
        if not locked.is_active or locked.account_status != User.AccountStatus.ACTIVE:
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)
        locked.account_status = User.AccountStatus.DEACTIVATED
        locked.is_active = False
        locked.save(update_fields=["account_status", "is_active", "updated_at"])
        revoked = revoke_user_sessions(locked)
        audit.record(
            actor=user,
            action_code="account.deactivated",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
            after={"account_status": locked.account_status, "sessions_revoked": revoked},
        )
        account_emails.send_security_email(
            to_email=locked.email,
            subject="Your KIUT Cyber Competition account was deactivated",
            message=(
                f"Hello {locked.full_name or locked.username},\n\n"
                "Your account was deactivated and all sessions were signed out.\n"
                "Contact the competition organisers if you need help with recovery.\n\n"
                "KIUT Cyber Competition"
            ),
        )


def delete_account(request, user: User, current_password: str, confirm: bool) -> None:
    """Permanently close an ordinary account and anonymize personal fields.

    Competition records reference the user row with PROTECT and must stay intact
    for scoring, certificates and audit retention. The account is therefore
    irreversibly closed and scrubbed instead of deleting the row and breaking
    those records.
    """
    if not confirm:
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"confirm": ["Confirm that you want to delete your account."]}},
        )
    if not user.check_password(current_password or ""):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"current_password": ["The current password is not correct."]}},
        )
    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=user.pk)
        if (
            locked.is_administrator
            or locked.account_category == User.AccountCategory.ADMINISTRATOR
            or locked.is_staff
            or locked.is_superuser
        ):
            raise ApiError(
                "ADMIN_ACCOUNT_PROTECTED",
                "Administrator accounts cannot be deleted from account settings.",
                403,
            )
        if locked.is_anonymized or not locked.is_active or locked.account_status != User.AccountStatus.ACTIVE:
            raise ApiError("ACCOUNT_INACTIVE", "This account is not active.", 403)

        old_photo_name = locked.profile_photo.name if locked.profile_photo else ""
        revoked = revoke_user_sessions(locked)

        safe_username = f"participant_{locked.pk}"
        if User.objects.filter(username__iexact=safe_username).exclude(pk=locked.pk).exists():
            safe_username = f"deleted_{locked.pk}_{secrets.token_hex(3)}"[:30]
        locked.email = f"anonymized-{locked.pk}@invalid.local"
        locked.username = safe_username
        locked.first_name = ""
        locked.last_name = ""
        locked.full_name = "Deleted account"
        locked.phone_number = ""
        locked.gender = User.Gender.RATHER_NOT_SAY
        locked.profile_photo = ""
        locked.registration_number = ""
        locked.registration_number_normalized = ""
        locked.university = None
        locked.email_verified_at = None
        locked.public_listing_opt_out = True
        locked.is_anonymized = True
        locked.account_status = User.AccountStatus.DEACTIVATED
        locked.is_active = False
        locked.is_staff = False
        locked.is_superuser = False
        locked.must_change_password = False
        locked.mfa_enabled = False
        locked.mfa_secret_encrypted = ""
        locked.mfa_confirmed_at = None
        locked.mfa_recovery_codes = []
        locked.onboarding_tours = {}
        locked.set_unusable_password()
        locked.save(
            update_fields=[
                "email",
                "username",
                "first_name",
                "last_name",
                "full_name",
                "phone_number",
                "gender",
                "profile_photo",
                "registration_number",
                "registration_number_normalized",
                "university",
                "email_verified_at",
                "public_listing_opt_out",
                "is_anonymized",
                "account_status",
                "is_active",
                "is_staff",
                "is_superuser",
                "must_change_password",
                "mfa_enabled",
                "mfa_secret_encrypted",
                "mfa_confirmed_at",
                "mfa_recovery_codes",
                "onboarding_tours",
                "password",
                "updated_at",
            ]
        )
        if old_photo_name:
            try:
                locked.profile_photo.storage.delete(old_photo_name)
            except OSError:
                pass

        from apps.challenges.models import ChallengeTimer, HintAccess
        from apps.notifications.models import Notification, NotificationPreference

        PasswordResetToken.objects.filter(user=locked).delete()
        EmailVerificationToken.objects.filter(user=locked).delete()
        RoleAssignment.objects.filter(user=locked).delete()
        PermissionGrant.objects.filter(user=locked).delete()
        HintAccess.objects.filter(user=locked).delete()
        ChallengeTimer.objects.filter(user=locked).delete()
        Notification.objects.filter(user=locked).delete()
        NotificationPreference.objects.filter(user=locked).delete()
        locked.targeted_announcements.clear()

        audit.record(
            actor=locked,
            action_code="account.deleted",
            target_type="user",
            target_id=locked.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
            after={
                "account_status": locked.account_status,
                "anonymized": True,
                "sessions_revoked": revoked,
            },
        )


def regenerate_mfa_recovery_codes(request, user: User, current_password: str) -> list[str]:
    if not user.is_administrator or not user.has_confirmed_mfa:
        raise ApiError("MFA_NOT_ENROLLED", "MFA is not enrolled for this account.", 400)
    if not user.check_password(current_password or ""):
        raise ApiError(
            "VALIDATION_ERROR",
            "Some fields are invalid.",
            400,
            {"fields": {"current_password": ["The current password is not correct."]}},
        )
    mfa_verified = bool(getattr(getattr(request, "_request", request), "session", {}).get("mfa_verified"))
    if not mfa_verified and not development_mode():
        raise ApiError("MFA_REQUIRED", "Multi-factor authentication is required.", 403)
    plain_codes, hashed_codes = mfa_utils.generate_recovery_codes()
    with transaction.atomic():
        locked = User.objects.select_for_update().get(pk=user.pk)
        locked.mfa_recovery_codes = hashed_codes
        locked.save(update_fields=["mfa_recovery_codes", "updated_at"])
        audit.record(
            actor=user,
            action_code="auth.mfa_recovery_codes_regenerated",
            target_type="user",
            target_id=user.pk,
            request=request,
            outcome=AuditLog.Outcome.SUCCESS,
        )
    _notify_security(
        user=user,
        title="MFA recovery codes replaced",
        message=(
            "New MFA recovery codes were generated and old codes no longer work. "
            "If you did not make this change, contact the competition organisers immediately."
        ),
        email_subject="MFA recovery codes replaced",
        email_body=(
            "New MFA recovery codes were generated and old codes no longer work. "
            "If you did not make this change, contact the competition organisers immediately."
        ),
        request=request,
    )
    return plain_codes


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
    pending_email = (
        EmailVerificationToken.objects.filter(
            user=user,
            purpose=EmailVerificationToken.Purpose.CHANGE,
            used_at__isnull=True,
            expires_at__gt=timezone.now(),
        )
        .order_by("-created_at")
        .values_list("email", flat=True)
        .first()
    )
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
        "email_verified": user.email_verified_at is not None,
        "pending_email": pending_email,
        "account_category": user.effective_category,
        "account_status": user.account_status,
        "university": (
            {"id": university.pk, "name": university.name, "short_name": university.short_name, "is_unlisted": university.is_unlisted}
            if university
            else None
        ),
    }


def update_account_profile(user: User, data: dict, *, request=None) -> dict:
    if "university" in data or "other_university" in data:
        raise ApiError(
            "UNIVERSITY_IMMUTABLE",
            "Your university cannot be changed after registration.",
            400,
            {"fields": {"university": ["Your university cannot be changed after registration."]}},
        )
    before = {
        "first_name": user.first_name,
        "last_name": user.last_name,
        "username": user.username,
        "email": user.email,
        "phone_number": user.phone_number,
        "gender": user.gender,
        "university_id": user.university_id,
    }
    pending_email = None
    requested_email = _normalize_email(data.get("email")) if "email" in data else ""
    email_change_requested = bool(requested_email and requested_email != before["email"])
    if email_change_requested:
        current_password = data.get("current_password") or ""
        if not current_password:
            raise ApiError(
                "VALIDATION_ERROR",
                "Some fields are invalid.",
                400,
                {"fields": {"current_password": ["Enter your current password to change your email address."]}},
            )
        result = request_email_change(user, current_password, requested_email, request=request)
        pending_email = result["pending_email"]
    updatable = []
    for field in ("first_name", "last_name", "username", "phone_number", "gender"):
        if field in data:
            setattr(user, field, data[field])
            updatable.append(field)
    if "first_name" in data or "last_name" in data:
        first = data.get("first_name", user.first_name)
        last = data.get("last_name", user.last_name)
        user.full_name = f"{first} {last}".strip()
        updatable.append("full_name")
    if not updatable:
        payload = account_profile_payload(user)
        payload["pending_email"] = pending_email or payload.get("pending_email")
        return payload

    try:
        with transaction.atomic():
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
    if before.get("username") != user.username or email_change_requested:
        from apps.notifications import services as notification_services

        notification_services.notify(
            user=user,
            kind="ACCOUNT",
            category="ACCOUNT",
            title="Account details updated",
            message=(
                "Your account details or email change request were updated. If you did not make this change, "
                "contact the competition organisers immediately."
            ),
            action_url="/settings?section=account",
        )
    payload = account_profile_payload(user)
    if pending_email:
        payload["pending_email"] = pending_email
    return payload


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


def _participant_search_rank(user, term: str) -> int | None:
    """Rank genuine participant matches: exact, then prefix, then substring.

    Only identity fields (username and name parts) are searchable. University
    names are excluded so short queries like "te" cannot match every account
    from a university whose name happens to contain those letters.
    """
    needle = term.lower()
    values = [
        (user.username or "").lower(),
        (user.full_name or "").lower(),
        (user.first_name or "").lower(),
        (user.last_name or "").lower(),
    ]
    values = [value for value in values if value]
    if not values:
        return None
    if any(value == needle for value in values):
        return 0
    if any(value.startswith(needle) for value in values):
        return 1
    if any(needle in value for value in values):
        return 2
    return None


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
    if len(term) < 2 or event is None:
        return []
    standings = scoring_services.leaderboard(event, public=True)
    by_username = {row["username"]: row for row in standings}
    results: list[dict] = []
    seen: set[int] = set()

    if development_mode():
        candidates = list(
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
            )
            .select_related("university")
            .distinct()
        )
        ranked = []
        for user in candidates:
            rank = _participant_search_rank(user, term)
            if rank is not None:
                ranked.append((rank, (user.username or "").lower(), user.pk, user))
        ranked.sort(key=lambda item: item[:3])
        users = [item[3] for item in ranked[:limit]]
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
        )
    )
    ranked = []
    for reg in regs:
        rank = _participant_search_rank(reg.user, term)
        if rank is None:
            continue
        ranked.append((rank, (reg.user.username or "").lower(), reg.pk, reg))
    ranked.sort(key=lambda item: item[:3])
    for _rank, _username, _pk, reg in ranked:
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
            "email_verified": user.email_verified_at is not None,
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
        if role == RoleName.SUPER_ADMINISTRATOR:
            existing_super = RoleAssignment.objects.filter(
                role=RoleName.SUPER_ADMINISTRATOR, revoked_at__isnull=True
            ).exclude(user=target).exists()
            if existing_super:
                raise ApiError("VALIDATION_ERROR", "A Super Administrator already exists.", 400, {"fields": {"role": ["Only one Super Administrator is allowed."]}})
        existing = RoleAssignment.objects.filter(user=target, role=role, revoked_at__isnull=True).first()
        if existing:
            return target
        try:
            assignment = RoleAssignment.objects.create(
                user=target, role=role, granted_by=actor, reason=reason.strip()[:255]
            )
        except IntegrityError:
            raise ApiError("VALIDATION_ERROR", "A Super Administrator already exists.", 400, {"fields": {"role": ["Only one Super Administrator is allowed."]}})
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
    _revoke_for_permission_change(target, request)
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
        if role == RoleName.SUPER_ADMINISTRATOR:
            raise ApiError("FORBIDDEN", "The Super Administrator role cannot be revoked.", 403)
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
    _revoke_for_permission_change(target, request)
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
