"""Request correlation and session timeout middleware."""

import uuid
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import logout
from django.utils import timezone


class RequestIdMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request.request_id = uuid.uuid4().hex
        response = self.get_response(request)
        response["X-Request-ID"] = request.request_id
        return response


class SessionIdleTimeoutMiddleware:
    """Enforce idle and absolute session expiry for authenticated sessions.

    The absolute limit uses SESSION_COOKIE_AGE; the idle limit uses
    SESSION_IDLE_TIMEOUT_SECONDS. An expired session is flushed so the next
    API call returns 401 and the SPA redirects to login.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated and hasattr(request, "session"):
            now = timezone.now()
            started_raw = request.session.get("session_started_at")
            last_raw = request.session.get("last_activity")
            expired = False
            try:
                started = timezone.datetime.fromisoformat(started_raw) if started_raw else None
                last = timezone.datetime.fromisoformat(last_raw) if last_raw else None
                if started and now - started > timedelta(seconds=settings.SESSION_COOKIE_AGE):
                    expired = True
                if last and now - last > timedelta(seconds=settings.SESSION_IDLE_TIMEOUT_SECONDS):
                    expired = True
            except (TypeError, ValueError):
                expired = True
            if expired:
                logout(request)
            else:
                if not started_raw:
                    request.session["session_started_at"] = now.isoformat()
                request.session["last_activity"] = now.isoformat()
        return self.get_response(request)
