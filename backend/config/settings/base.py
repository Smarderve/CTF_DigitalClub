"""Base settings shared by every environment.

Values come from environment variables (and an optional backend/.env file).
No production secret has a working default: production settings refuse to start
without a real DJANGO_SECRET_KEY.
"""

import os
import urllib.parse
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parents[2]
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def env_int(name: str, default: int) -> int:
    value = os.environ.get(name)
    if value is None or value.strip() == "":
        return default
    return int(value)


def env_list(name: str, default: str = "") -> list[str]:
    value = os.environ.get(name, default)
    return [item.strip() for item in value.split(",") if item.strip()]


SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "")
DEBUG = env_bool("DJANGO_DEBUG", False)
ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1")

INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "rest_framework",
    "corsheaders",
    "apps.accounts.apps.AccountsConfig",
    "apps.events.apps.EventsConfig",
    "apps.universities.apps.UniversitiesConfig",
    "apps.registrations.apps.RegistrationsConfig",
    "apps.challenges.apps.ChallengesConfig",
    "apps.submissions.apps.SubmissionsConfig",
    "apps.scoring.apps.ScoringConfig",
    "apps.announcements.apps.AnnouncementsConfig",
    "apps.tickets.apps.TicketsConfig",
    "apps.notifications.apps.NotificationsConfig",
    "apps.audit.apps.AuditConfig",
    "apps.administration.apps.AdministrationConfig",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.accounts.middleware.RequestIdMiddleware",
    "apps.accounts.middleware.SessionIdleTimeoutMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {"context_processors": []},
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# --- Database -------------------------------------------------------------
# PostgreSQL is the project database. DB_ENGINE=sqlite exists only as an
# optional local convenience when no PostgreSQL server is available.
DB_ENGINE = os.environ.get("DB_ENGINE", "postgres").strip().lower()
if DB_ENGINE == "sqlite":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": os.environ.get("SQLITE_PATH", str(BASE_DIR / "db.sqlite3")),
        }
    }
else:
    # Vercel marketplace databases inject DATABASE_URL. Explicit POSTGRES_*
    # values are still supported for local and self-managed databases.
    _database_url = os.environ.get("DATABASE_URL", "").strip()
    if _database_url:
        _parsed = urllib.parse.urlparse(_database_url)
        _db_name = _parsed.path.lstrip("/")
        _db_user = urllib.parse.unquote(_parsed.username or "")
        _db_password = urllib.parse.unquote(_parsed.password or "")
        _db_host = _parsed.hostname or "127.0.0.1"
        _db_port = str(_parsed.port or 5432)
        _db_query = urllib.parse.parse_qs(_parsed.query)
        _db_sslmode = (_db_query.get("sslmode") or [os.environ.get("POSTGRES_SSLMODE", "require")])[0]
    else:
        _db_name = os.environ.get("POSTGRES_DB", "kiut_ctf")
        _db_user = os.environ.get("POSTGRES_USER", "kiut_ctf")
        _db_password = os.environ.get("POSTGRES_PASSWORD", "")
        _db_host = os.environ.get("POSTGRES_HOST", "127.0.0.1")
        _db_port = os.environ.get("POSTGRES_PORT", "5432")
        _db_sslmode = os.environ.get("POSTGRES_SSLMODE", "prefer")
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": _db_name,
            "USER": _db_user,
            "PASSWORD": _db_password,
            "HOST": _db_host,
            "PORT": _db_port,
            "CONN_MAX_AGE": env_int("POSTGRES_CONN_MAX_AGE", 60),
            "OPTIONS": {"sslmode": _db_sslmode},
        }
    }

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Uploaded identity documents are private. They are served only through an
# authorised API view, never by a public MEDIA_URL route.
MEDIA_ROOT = BASE_DIR / "private_media"
DATA_UPLOAD_MAX_MEMORY_SIZE = 10 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024

AUTH_USER_MODEL = "accounts.User"

AUTHENTICATION_BACKENDS = ["django.contrib.auth.backends.ModelBackend"]

# Argon2id is the preferred password hasher. Older hashers remain for upgrades.
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2SHA1PasswordHasher",
    "django.contrib.auth.hashers.ScryptPasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 8},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# --- Sessions and CSRF (D-02: server-side sessions) -----------------------
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_NAME = "kiut_sessionid"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", False)
SESSION_COOKIE_AGE = env_int("DJANGO_SESSION_COOKIE_AGE_SECONDS", 8 * 60 * 60)
SESSION_SAVE_EVERY_REQUEST = True
SESSION_IDLE_TIMEOUT_SECONDS = env_int("DJANGO_SESSION_IDLE_TIMEOUT_SECONDS", 30 * 60)

CSRF_COOKIE_NAME = "kiut_csrftoken"
CSRF_COOKIE_HTTPONLY = False  # The SPA must read it to send X-CSRFToken.
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", False)
CSRF_TRUSTED_ORIGINS = env_list(
    "DJANGO_CSRF_TRUSTED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)

# --- CORS: same-site deployment preferred, credentials allowed ------------
CORS_ALLOWED_ORIGINS = env_list(
    "DJANGO_CORS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
CORS_ALLOW_CREDENTIALS = True

# --- Django REST Framework ------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework.authentication.SessionAuthentication",
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "EXCEPTION_HANDLER": "common.exceptions.api_exception_handler",
    "UNAUTHENTICATED_USER": "django.contrib.auth.models.AnonymousUser",
}

# --- Security defaults ----------------------------------------------------
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"
SESSION_COOKIE_DOMAIN = None

# --- Application policy ---------------------------------------------------
CONSENT_VERSION = os.environ.get("CONSENT_VERSION", "2026-12")
LOGIN_MAX_FAILURES = env_int("DJANGO_LOGIN_MAX_FAILURES", 5)
LOGIN_FAILURE_WINDOW_SECONDS = env_int("DJANGO_LOGIN_FAILURE_WINDOW_SECONDS", 15 * 60)
LOGIN_LOCKOUT_SECONDS = env_int("DJANGO_LOGIN_LOCKOUT_SECONDS", 15 * 60)
MFA_ISSUER = os.environ.get("MFA_ISSUER", "KIUT Cyber CTF")
MFA_ENCRYPTION_KEY = os.environ.get("MFA_ENCRYPTION_KEY", "")
SUBMISSION_RATE_LIMIT_PER_MINUTE = env_int("SUBMISSION_RATE_LIMIT_PER_MINUTE", 30)
CHALLENGE_ATTACHMENT_MAX_BYTES = env_int("CHALLENGE_ATTACHMENT_MAX_BYTES", 20 * 1024 * 1024)
RETENTION_DOCUMENT_DAYS = env_int("RETENTION_DOCUMENT_DAYS", 14)
RETENTION_IDENTITY_DAYS = env_int("RETENTION_IDENTITY_DAYS", 365)
RETENTION_SUBMISSION_DAYS = env_int("RETENTION_SUBMISSION_DAYS", 90)
RETENTION_CHECKIN_DAYS = env_int("RETENTION_CHECKIN_DAYS", 90)
RETENTION_AUDIT_DAYS = env_int("RETENTION_AUDIT_DAYS", 365)
RETENTION_SECURITY_LOG_DAYS = env_int("RETENTION_SECURITY_LOG_DAYS", 30)

# --- Logging: structured JSON, no secrets ---------------------------------
LOG_LEVEL = os.environ.get("DJANGO_LOG_LEVEL", "INFO")
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "json": {
            "()": "config.logging_formatters.JsonFormatter",
        }
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "json",
        }
    },
    "root": {"handlers": ["console"], "level": LOG_LEVEL},
    "loggers": {
        "django": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "django.request": {"handlers": ["console"], "level": "ERROR", "propagate": False},
        "apps": {"handlers": ["console"], "level": LOG_LEVEL, "propagate": False},
    },
}
