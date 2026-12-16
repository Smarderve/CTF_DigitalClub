"""TOTP MFA helpers: secret encryption, provisioning URI and recovery codes."""

import base64
import hashlib
import secrets

import pyotp
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.contrib.auth.hashers import check_password, make_password


def _fernet() -> Fernet:
    configured = getattr(settings, "MFA_ENCRYPTION_KEY", "")
    if configured:
        key = configured.encode()
    else:
        digest = hashlib.sha256(("mfa:" + settings.SECRET_KEY).encode()).digest()
        key = base64.urlsafe_b64encode(digest)
    return Fernet(key)


def encrypt_secret(secret: str) -> str:
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(token: str) -> str:
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        return ""


def generate_secret() -> str:
    return pyotp.random_base32(length=32)


def provisioning_uri(secret: str, email: str) -> str:
    totp = pyotp.TOTP(secret)
    return totp.provisioning_uri(name=email, issuer_name=settings.MFA_ISSUER)


def verify_totp(secret: str, code: str) -> bool:
    code = (code or "").strip().replace(" ", "")
    if not code.isdigit() or len(code) != 6 or not secret:
        return False
    return pyotp.TOTP(secret).verify(code, valid_window=1)


def generate_recovery_codes(count: int = 8) -> tuple[list[str], list[str]]:
    plain = [f"{secrets.token_hex(3)}-{secrets.token_hex(3)}" for _ in range(count)]
    hashed = [make_password(code.lower()) for code in plain]
    return plain, hashed


def consume_recovery_code(code: str, hashed_codes: list[str]) -> tuple[bool, list[str]]:
    candidate = (code or "").strip().lower()
    remaining = list(hashed_codes or [])
    if not candidate:
        return False, remaining
    for index, hashed in enumerate(remaining):
        if check_password(candidate, hashed):
            remaining.pop(index)
            return True, remaining
    return False, remaining
