"""Server-side session and account validation for long-lived SSE streams."""

from datetime import timedelta
from urllib.parse import urlparse

from django.conf import settings
from django.utils import timezone


def origin_is_allowed(request) -> bool:
    """Allow same-origin requests and configured trusted frontend origins."""
    origin = request.headers.get("Origin")
    if not origin:
        return True
    parsed = urlparse(origin)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return False
    if origin in getattr(settings, "CORS_ALLOWED_ORIGINS", []):
        return True
    if origin in getattr(settings, "CSRF_TRUSTED_ORIGINS", []):
        return True
    request_origin = f"{request.scheme}://{request.get_host()}"
    return origin == request_origin


def session_is_valid_for_stream(user_id: int, session_key: str | None) -> bool:
    """Revalidate the server-side session and account while a stream is open.

    The stream must end when the session is revoked, expires, or the account is
    suspended/inactive. No client-supplied user id is trusted.
    """
    if not session_key or not user_id:
        return False

    from django.contrib.auth import get_user_model
    from django.contrib.sessions.backends.db import SessionStore
    from django.contrib.sessions.models import Session

    now = timezone.now()
    if not Session.objects.filter(session_key=session_key, expire_date__gt=now).exists():
        return False
    try:
        session_data = SessionStore(session_key=session_key).load()
    except Exception:
        return False
    if not session_data:
        return False
    if str(session_data.get("_auth_user_id")) != str(user_id):
        return False

    started_raw = session_data.get("session_started_at")
    last_raw = session_data.get("last_activity")
    try:
        if started_raw:
            started = timezone.datetime.fromisoformat(started_raw)
            if now - started > timedelta(seconds=settings.SESSION_COOKIE_AGE):
                return False
        if last_raw:
            last = timezone.datetime.fromisoformat(last_raw)
            if now - last > timedelta(seconds=settings.SESSION_IDLE_TIMEOUT_SECONDS):
                return False
    except (TypeError, ValueError):
        return False

    user = (
        get_user_model()
        .objects.filter(pk=user_id)
        .values("is_active", "account_status")
        .first()
    )
    if user is None or not user["is_active"]:
        return False
    return user["account_status"] in {"ACTIVE", "PENDING_VERIFICATION"}
