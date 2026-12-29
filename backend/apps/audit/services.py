"""Append-only audit service. No domain imports."""

import hashlib
import ipaddress

from django.conf import settings

from apps.audit.models import AuditLog

FORBIDDEN_KEYS = {
    "password",
    "password_hash",
    "password_confirm",
    "session",
    "sessionid",
    "session_key",
    "csrf",
    "csrftoken",
    "cookie",
    "authorization",
    "token",
    "access_token",
    "refresh_token",
    "token_hash",
    "ticket_token",
    "raw_token",
    "flag",
    "flag_hash",
    "raw_flag",
    "secret",
    "secret_key",
    "private_key",
    "api_key",
    "mfa_secret",
    "mfa_secret_encrypted",
    "recovery_code",
    "recovery_codes",
    "model_dump",
}


def truncate_ip(ip: str | None) -> str:
    """Return a truncated IP string suitable for logs and audit entries."""
    if not ip:
        return ""
    try:
        address = ipaddress.ip_address(ip)
    except ValueError:
        return ""
    if isinstance(address, ipaddress.IPv4Address):
        return ".".join(str(address).split(".")[:3]) + ".0"
    network = ipaddress.IPv6Network((address, 64), strict=False)
    return str(network.network_address) + "/64"


def hash_identifier(value: str) -> str:
    return hashlib.sha256(f"{settings.SECRET_KEY}:{value}".encode()).hexdigest()


def client_ip(request) -> str:
    if request is None:
        return ""
    if getattr(settings, "TRUST_X_FORWARDED_FOR", False):
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if forwarded:
            # The closest trusted proxy appends its client address at the right.
            # Ignore malformed entries and any client-supplied entries to the left.
            for candidate in reversed(forwarded.split(",")):
                candidate = candidate.strip()
                if not candidate:
                    continue
                try:
                    ipaddress.ip_address(candidate)
                except ValueError:
                    continue
                return candidate
    return request.META.get("REMOTE_ADDR", "")


def _scrub(data):
    if isinstance(data, dict):
        return {
            key: _scrub(value)
            for key, value in data.items()
            if str(key).lower() not in FORBIDDEN_KEYS
        }
    if isinstance(data, (list, tuple)):
        return [_scrub(item) for item in data]
    return data


def record(
    *,
    actor=None,
    action_code: str,
    target_type: str = "",
    target_id: str = "",
    reason: str = "",
    outcome: str = AuditLog.Outcome.SUCCESS,
    request=None,
    before: dict | None = None,
    after: dict | None = None,
    event_id: int | None = None,
) -> AuditLog:
    return AuditLog.objects.create(
        actor=actor,
        action_code=action_code,
        target_type=target_type,
        target_id=str(target_id) if target_id else "",
        event_id=event_id,
        before_state=_scrub(before) if before else None,
        after_state=_scrub(after) if after else None,
        reason=reason[:255],
        request_id=getattr(request, "request_id", "") if request else "",
        ip_truncated=truncate_ip(client_ip(request)),
        outcome=outcome,
    )
