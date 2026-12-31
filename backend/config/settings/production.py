"""Production settings.

Fails closed when required security values are missing or placeholder-like.
On Render, ALLOWED_HOSTS falls back to RENDER_EXTERNAL_HOSTNAME. On Vercel,
host and CSRF origins fall back to the deployment host variables. Set
DJANGO_ALLOWED_HOSTS and DJANGO_CSRF_TRUSTED_ORIGINS for custom domains and
for the Vercel frontend origin when the backend runs on Render.
"""

import os

from cryptography.fernet import Fernet

from .base import *  # noqa: F401,F403

DEBUG = False

if env_bool("KIUT_DEVELOPMENT_MODE", False):  # noqa: F405
    raise ValueError("KIUT_DEVELOPMENT_MODE must not be enabled in production.")
DEVELOPMENT_MODE = False

if env_bool("DJANGO_DEBUG", False):  # noqa: F405
    raise ValueError("DJANGO_DEBUG must be false in production.")

if not SECRET_KEY or SECRET_KEY.startswith("replace-") or "dev-only-insecure" in SECRET_KEY or len(SECRET_KEY) < 40:  # noqa: F405
    raise ValueError("DJANGO_SECRET_KEY must be set to a long random value in production.")

if DB_ENGINE != "postgres":  # noqa: F405
    raise ValueError("Production requires PostgreSQL (DB_ENGINE=postgres).")

_database = DATABASES["default"]  # noqa: F405
if _database.get("ENGINE") != "django.db.backends.postgresql":
    raise ValueError("Production requires PostgreSQL. SQLite and other database engines are not allowed.")

if not _database.get("NAME") or not _database.get("HOST"):
    raise ValueError("Production database configuration must include a database name and host.")

if not os.environ.get("DATABASE_URL", "").strip():
    _missing_postgres = [
        name
        for name in ("POSTGRES_DB", "POSTGRES_USER", "POSTGRES_PASSWORD", "POSTGRES_HOST")
        if not os.environ.get(name, "").strip()
    ]
    if _missing_postgres:
        raise ValueError(
            "Production requires DATABASE_URL or complete POSTGRES_* settings. Missing: "
            + ", ".join(_missing_postgres)
        )

_database_options = dict(_database.get("OPTIONS") or {})
if str(_database_options.get("sslmode", "")).lower() not in {"require", "verify-ca", "verify-full"}:
    _database_options["sslmode"] = "require"
_database["OPTIONS"] = _database_options

# Use SMTP in production when an email host is configured and no backend was
# explicitly selected. A configured provider is required for password recovery
# and email verification emails to reach users.
if not os.environ.get("DJANGO_EMAIL_BACKEND", "").strip() and EMAIL_HOST:  # noqa: F405
    EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"

SESSION_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", True)  # noqa: F405
CSRF_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", True)  # noqa: F405
if not SESSION_COOKIE_SECURE or not CSRF_COOKIE_SECURE:  # noqa: F405
    raise ValueError("DJANGO_SECURE_COOKIES must be true in production.")

SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", True)  # noqa: F405
if not SECURE_SSL_REDIRECT:
    raise ValueError("DJANGO_SECURE_SSL_REDIRECT must be true in production.")
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if env_bool("DJANGO_SECURE_PROXY_SSL_HEADER", True) else None  # noqa: F405
if not SECURE_PROXY_SSL_HEADER:
    raise ValueError("DJANGO_SECURE_PROXY_SSL_HEADER must be true in production.")
SECURE_HSTS_SECONDS = env_int("DJANGO_SECURE_HSTS_SECONDS", 31536000)  # noqa: F405
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True

SECURE_CONTENT_TYPE_NOSNIFF = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "")  # noqa: F405
if not ALLOWED_HOSTS:
    fallback_hosts = []
    for host in (
        os.environ.get("VERCEL_URL", "").strip(),
        os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip(),
        os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip(),
    ):
        if host and host not in fallback_hosts:
            fallback_hosts.append(host)
    ALLOWED_HOSTS = fallback_hosts
if not ALLOWED_HOSTS:
    raise ValueError("DJANGO_ALLOWED_HOSTS must be set in production.")
if any("*" in host for host in ALLOWED_HOSTS):
    raise ValueError("DJANGO_ALLOWED_HOSTS must not contain wildcards in production.")

CORS_ALLOWED_ORIGINS = env_list("DJANGO_CORS_ALLOWED_ORIGINS", "")  # noqa: F405
if any("*" in origin for origin in CORS_ALLOWED_ORIGINS):
    raise ValueError("DJANGO_CORS_ALLOWED_ORIGINS must not contain wildcards in production.")
if any(not origin.startswith("https://") for origin in CORS_ALLOWED_ORIGINS):
    raise ValueError("DJANGO_CORS_ALLOWED_ORIGINS entries must use https:// in production.")

CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS", "")  # noqa: F405
if not CSRF_TRUSTED_ORIGINS:
    CSRF_TRUSTED_ORIGINS = [
        f"https://{host}"
        for host in (
            os.environ.get("VERCEL_URL", "").strip(),
            os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip(),
        )
        if host
    ]
if not CSRF_TRUSTED_ORIGINS:
    raise ValueError("DJANGO_CSRF_TRUSTED_ORIGINS must be set in production.")
if any("*" in origin for origin in CSRF_TRUSTED_ORIGINS):
    raise ValueError("DJANGO_CSRF_TRUSTED_ORIGINS must not contain wildcards in production.")
if any(not origin.startswith("https://") for origin in CSRF_TRUSTED_ORIGINS):
    raise ValueError("DJANGO_CSRF_TRUSTED_ORIGINS entries must use https:// in production.")

TRUST_X_FORWARDED_FOR = env_bool("DJANGO_TRUST_X_FORWARDED_FOR", True)  # noqa: F405

_local_certificate_hosts = (
    "http://127.0.0.1",
    "http://localhost",
    "http://[::1]",
    "http://0.0.0.0",
)
if not CERTIFICATE_PUBLIC_BASE_URL or CERTIFICATE_PUBLIC_BASE_URL.startswith(_local_certificate_hosts):  # noqa: F405
    if CSRF_TRUSTED_ORIGINS:
        CERTIFICATE_PUBLIC_BASE_URL = CSRF_TRUSTED_ORIGINS[0].rstrip("/")
    elif os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip():
        CERTIFICATE_PUBLIC_BASE_URL = f"https://{os.environ['VERCEL_PROJECT_PRODUCTION_URL'].strip()}"
if not CERTIFICATE_PUBLIC_BASE_URL.startswith("https://"):
    raise ValueError("CERTIFICATE_PUBLIC_BASE_URL must use https:// in production.")

if MFA_ENCRYPTION_KEY:  # noqa: F405
    try:
        Fernet(MFA_ENCRYPTION_KEY.encode())  # noqa: F405
    except Exception as exc:
        raise ValueError("MFA_ENCRYPTION_KEY must be a valid Fernet key.") from exc
