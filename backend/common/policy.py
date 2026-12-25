"""Environment access policy.

Development mode is controlled only by backend settings (environment variable
KIUT_DEVELOPMENT_MODE with safe defaults per settings module). It can never be
enabled by a request parameter or a frontend flag. Production forces it off.
"""

from django.conf import settings


def development_mode() -> bool:
    return bool(getattr(settings, "DEVELOPMENT_MODE", False))


def account_can_participate(user) -> bool:
    if user is None or not getattr(user, "is_active", False):
        return False
    status = getattr(user, "account_status", "")
    if status == "ACTIVE":
        return True
    return development_mode() and status == "PENDING_VERIFICATION"


def registration_is_approved(registration) -> bool:
    if registration is None:
        return False
    if registration.status == "APPROVED":
        return True
    return development_mode() and registration.status in (
        "SUBMITTED",
        "SLOT_RESERVED",
        "UNDER_REVIEW",
    )


def approved_registration_statuses() -> list[str]:
    statuses = ["APPROVED"]
    if development_mode():
        statuses += ["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW"]
    return statuses


def active_account_statuses() -> list[str]:
    statuses = ["ACTIVE"]
    if development_mode():
        statuses += ["PENDING_VERIFICATION"]
    return statuses


def event_is_playable(event) -> bool:
    """True when participants may play the event under the active policy."""
    if event is None:
        return False
    if development_mode():
        # Local/dev testing is possible while the event is published or open for
        # registration. Draft and archived events stay hidden.
        return event.state not in ("DRAFT", "ARCHIVED")
    return event.state in ("ACTIVE", "FROZEN")


def event_is_visible(event) -> bool:
    return event is not None and event.state != "DRAFT"
