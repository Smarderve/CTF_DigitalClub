"""Safe security email delivery. Tokens are passed only in the email body."""

import logging

from django.conf import settings
from django.core.mail import send_mail

logger = logging.getLogger("apps.accounts")


def send_security_email(*, to_email: str, subject: str, message: str) -> bool:
    """Send a transactional security email. Never raise or log the body."""
    recipient = (to_email or "").strip().lower()
    if not recipient:
        return False
    try:
        send_mail(
            subject,
            message,
            settings.DEFAULT_FROM_EMAIL,
            [recipient],
            fail_silently=False,
        )
        return True
    except Exception:  # noqa: BLE001 - provider failures must not leak details
        logger.warning(
            "Security email delivery failed",
            extra={"event": "security_email_failed", "subject": subject[:80]},
        )
        return False
