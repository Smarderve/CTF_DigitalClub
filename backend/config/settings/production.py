"""Production settings.

Fails closed when required security values are missing or placeholder-like.
On Vercel, host and CSRF origins fall back to the deployment host variables so
the same certificate works on preview and production URLs. Set
DJANGO_ALLOWED_HOSTS and DJANGO_CSRF_TRUSTED_ORIGINS in Vercel when a custom
domain is attached.
"""

from .base import *  # noqa: F401,F403

DEBUG = False

if not SECRET_KEY or SECRET_KEY.startswith("replace-") or "dev-only-insecure" in SECRET_KEY or len(SECRET_KEY) < 40:  # noqa: F405
    raise ValueError("DJANGO_SECRET_KEY must be set to a long random value in production.")

if DB_ENGINE != "postgres":  # noqa: F405
    raise ValueError("Production requires PostgreSQL (DB_ENGINE=postgres).")

SESSION_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", True)  # noqa: F405
CSRF_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", True)  # noqa: F405
if not SESSION_COOKIE_SECURE or not CSRF_COOKIE_SECURE:  # noqa: F405
    raise ValueError("DJANGO_SECURE_COOKIES must be true in production.")

SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", True)  # noqa: F405
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https") if env_bool("DJANGO_SECURE_PROXY_SSL_HEADER", True) else None  # noqa: F405
SECURE_HSTS_SECONDS = env_int("DJANGO_SECURE_HSTS_SECONDS", 31536000)  # noqa: F405
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True

SECURE_CONTENT_TYPE_NOSNIFF = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SAMESITE = "Lax"

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "")  # noqa: F405
if not ALLOWED_HOSTS:
    vercel_hosts = [
        host
        for host in (
            os.environ.get("VERCEL_URL", "").strip(),
            os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip(),
        )
        if host
    ]
    if vercel_hosts:
        ALLOWED_HOSTS = [*vercel_hosts, ".vercel.app"]
if not ALLOWED_HOSTS:
    raise ValueError("DJANGO_ALLOWED_HOSTS must be set in production.")

CORS_ALLOWED_ORIGINS = env_list("DJANGO_CORS_ALLOWED_ORIGINS", "")  # noqa: F405

CSRF_TRUSTED_ORIGINS = env_list("DJANGO_CSRF_TRUSTED_ORIGINS", "")  # noqa: F405
if not CSRF_TRUSTED_ORIGINS:
    vercel_origins = [
        f"https://{host}"
        for host in (
            os.environ.get("VERCEL_URL", "").strip(),
            os.environ.get("VERCEL_PROJECT_PRODUCTION_URL", "").strip(),
        )
        if host
    ]
    CSRF_TRUSTED_ORIGINS = vercel_origins
