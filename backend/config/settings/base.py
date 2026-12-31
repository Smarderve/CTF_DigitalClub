"""Base settings shared by every environment.

Values come from environment variables (and an optional backend/.env file).
No production secret has a working default: production settings refuse to start
without a real DJANGO_SECRET_KEY.
"""

import os
from pathlib import Path

import dj_database_url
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
    "apps.progression.apps.ProgressionConfig",
    "apps.announcements.apps.AnnouncementsConfig",
    "apps.tickets.apps.TicketsConfig",
    "apps.certificates.apps.CertificatesConfig",
    "apps.notifications.apps.NotificationsConfig",
    "apps.audit.apps.AuditConfig",
    "apps.administration.apps.AdministrationConfig",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.accounts.middleware.RequestIdMiddleware",
    "apps.accounts.middleware.SessionIdleTimeoutMiddleware",
    "apps.accounts.middleware.SecurityHeadersMiddleware",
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
    # Render and other hosts inject DATABASE_URL. Explicit POSTGRES_* values
    # are still supported for local and self-managed databases.
    _database_url = os.environ.get("DATABASE_URL", "").strip()
    _conn_max_age = env_int("POSTGRES_CONN_MAX_AGE", 60)
    if _database_url:
        DATABASES = {
            "default": dj_database_url.parse(
                _database_url,
                conn_max_age=_conn_max_age,
                conn_health_checks=True,
            )
        }
    else:
        DATABASES = {
            "default": {
                "ENGINE": "django.db.backends.postgresql",
                "NAME": os.environ.get("POSTGRES_DB", "kiut_ctf"),
                "USER": os.environ.get("POSTGRES_USER", "kiut_ctf"),
                "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
                "HOST": os.environ.get("POSTGRES_HOST", "127.0.0.1"),
                "PORT": os.environ.get("POSTGRES_PORT", "5432"),
                "CONN_MAX_AGE": _conn_max_age,
                "OPTIONS": {"sslmode": os.environ.get("POSTGRES_SSLMODE", "prefer")},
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

# NIST SP 800-63B-4 aligned password policy: single-factor passwords need at
# least 15 characters; no arbitrary composition rules. Common, breached,
# repetitive, sequential and account-derived passwords are rejected.
PASSWORD_MIN_LENGTH = env_int("DJANGO_PASSWORD_MIN_LENGTH", 15)
PASSWORD_MAX_LENGTH = 1024
AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": PASSWORD_MIN_LENGTH},
    },
    {
        "NAME": "django.contrib.auth.password_validation.CommonPasswordValidator",
    },
    {
        "NAME": "apps.accounts.validators.KiutPasswordValidator",
    },
    {
        "NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator",
        "OPTIONS": {"max_similarity": 0.7},
    },
]

# --- Sessions and CSRF (D-02: server-side sessions) -----------------------
SESSION_ENGINE = "django.contrib.sessions.backends.db"
SESSION_COOKIE_NAME = "kiut_sessionid"
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = env_bool("DJANGO_SECURE_COOKIES", False)
SESSION_COOKIE_AGE = env_int("DJANGO_SESSION_COOKIE_AGE_SECONDS", 12 * 60 * 60)
SESSION_SAVE_EVERY_REQUEST = True
SESSION_IDLE_TIMEOUT_SECONDS = env_int("DJANGO_SESSION_IDLE_TIMEOUT_SECONDS", 12 * 60 * 60)
# Administrators get stricter session limits than ordinary participants.
ADMIN_SESSION_COOKIE_AGE = env_int("DJANGO_ADMIN_SESSION_COOKIE_AGE_SECONDS", 4 * 60 * 60)
ADMIN_SESSION_IDLE_TIMEOUT_SECONDS = env_int(
    "DJANGO_ADMIN_SESSION_IDLE_TIMEOUT_SECONDS", 30 * 60
)
REQUIRE_EMAIL_VERIFICATION = env_bool("REQUIRE_EMAIL_VERIFICATION", False)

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
    "DEFAULT_THROTTLE_RATES": {
        "registration": f"{env_int('REGISTRATION_RATE_LIMIT_PER_MINUTE', 30)}/minute",
        "username_availability": f"{env_int('USERNAME_AVAILABILITY_RATE_LIMIT_PER_MINUTE', 120)}/minute",
        "participant_search": f"{env_int('PARTICIPANT_SEARCH_RATE_LIMIT_PER_MINUTE', 120)}/minute",
        "public_metadata": f"{env_int('PUBLIC_METADATA_RATE_LIMIT_PER_MINUTE', 120)}/minute",
        "public_certificate_verify": f"{env_int('CERTIFICATE_VERIFY_RATE_LIMIT_PER_MINUTE', 60)}/minute",
        "certificate_sample": f"{env_int('CERTIFICATE_SAMPLE_RATE_LIMIT_PER_MINUTE', 30)}/minute",
        "ticket_lookup": f"{env_int('TICKET_LOOKUP_RATE_LIMIT_PER_MINUTE', 120)}/minute",
        "ticket_checkin": f"{env_int('TICKET_CHECKIN_RATE_LIMIT_PER_MINUTE', 300)}/minute",
        "report_export": f"{env_int('REPORT_EXPORT_RATE_LIMIT_PER_MINUTE', 30)}/minute",
        "password_reset": f"{env_int('PASSWORD_RESET_RATE_LIMIT_PER_MINUTE', 10)}/minute",
        "password_reset_confirm": f"{env_int('PASSWORD_RESET_CONFIRM_RATE_LIMIT_PER_MINUTE', 20)}/minute",
        "email_verification": f"{env_int('EMAIL_VERIFICATION_RATE_LIMIT_PER_MINUTE', 10)}/minute",
        "email_verification_confirm": f"{env_int('EMAIL_VERIFICATION_CONFIRM_RATE_LIMIT_PER_MINUTE', 20)}/minute",
        "mfa_management": f"{env_int('MFA_MANAGEMENT_RATE_LIMIT_PER_MINUTE', 10)}/minute",
    },
    "EXCEPTION_HANDLER": "common.exceptions.api_exception_handler",
    "UNAUTHENTICATED_USER": "django.contrib.auth.models.AnonymousUser",
}

# --- Security defaults ----------------------------------------------------
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = "same-origin"
SESSION_COOKIE_DOMAIN = None
SESSION_COOKIE_PATH = "/"

# --- Application policy ---------------------------------------------------
DEVELOPMENT_MODE = env_bool("KIUT_DEVELOPMENT_MODE", False)
CONSENT_VERSION = os.environ.get("CONSENT_VERSION", "2026-12")
LOGIN_MAX_FAILURES = env_int("DJANGO_LOGIN_MAX_FAILURES", 5)
LOGIN_FAILURE_WINDOW_SECONDS = env_int("DJANGO_LOGIN_FAILURE_WINDOW_SECONDS", 15 * 60)
LOGIN_LOCKOUT_SECONDS = env_int("DJANGO_LOGIN_LOCKOUT_SECONDS", 15 * 60)
# Only trust X-Forwarded-For when the application runs behind a trusted proxy.
TRUST_X_FORWARDED_FOR = env_bool("DJANGO_TRUST_X_FORWARDED_FOR", False)
MFA_ISSUER = os.environ.get("MFA_ISSUER", "KIUT Cyber CTF")
MFA_ENCRYPTION_KEY = os.environ.get("MFA_ENCRYPTION_KEY", "")

# --- Security email (password recovery, email verification, alerts) --------
EMAIL_BACKEND = os.environ.get(
    "DJANGO_EMAIL_BACKEND",
    "django.core.mail.backends.console.EmailBackend",
)
EMAIL_HOST = os.environ.get("EMAIL_HOST", "")
EMAIL_PORT = env_int("EMAIL_PORT", 587)
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = env_bool("EMAIL_USE_TLS", True)
EMAIL_USE_SSL = env_bool("EMAIL_USE_SSL", False)
EMAIL_TIMEOUT = env_int("EMAIL_TIMEOUT", 10)
DEFAULT_FROM_EMAIL = os.environ.get(
    "DEFAULT_FROM_EMAIL", "KIUT Cyber Competition <no-reply@kiut-cyber.local>"
)
FRONTEND_BASE_URL = os.environ.get("FRONTEND_BASE_URL", "http://127.0.0.1:5173").strip().rstrip("/")
PASSWORD_RESET_TIMEOUT_SECONDS = env_int("PASSWORD_RESET_TIMEOUT_SECONDS", 30 * 60)
PASSWORD_RESET_RESEND_COOLDOWN_SECONDS = env_int("PASSWORD_RESET_RESEND_COOLDOWN_SECONDS", 60)
EMAIL_VERIFICATION_TIMEOUT_SECONDS = env_int("EMAIL_VERIFICATION_TIMEOUT_SECONDS", 24 * 60 * 60)
EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = env_int("EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS", 60)
SUBMISSION_RATE_LIMIT_PER_MINUTE = env_int("SUBMISSION_RATE_LIMIT_PER_MINUTE", 30)
# --- Independent player progression ---------------------------------------
# Progression XP is separate from competition score. These values can be
# overridden per environment without changing scoring or leaderboard rules.
PROGRESSION_XP_BY_DIFFICULTY = {
    "EASY": 100,
    "MEDIUM": 175,
    "HARD": 275,
    "INSANE": 350,
    "EXPERT": 400,
}
PROGRESSION_LEVEL_BASE_XP = 100
PROGRESSION_LEVEL_STEP_XP = 25
PROGRESSION_TIERS = [
    {"key": "initiate", "label": "Initiate", "min_xp": 0, "description": "First steps into the arena."},
    {"key": "analyst", "label": "Analyst", "min_xp": 300, "description": "Reading systems and finding the first cracks."},
    {"key": "operator", "label": "Operator", "min_xp": 900, "description": "Turning findings into repeatable results."},
    {"key": "specialist", "label": "Specialist", "min_xp": 1800, "description": "Focused skill across multiple disciplines."},
    {"key": "expert", "label": "Expert", "min_xp": 3000, "description": "Solving hard problems under pressure."},
    {"key": "elite", "label": "Elite", "min_xp": 5000, "description": "Consistent high-level performance."},
    {"key": "master", "label": "Master", "min_xp": 8000, "description": "Deep command of offensive and defensive craft."},
    {"key": "grandmaster", "label": "Grandmaster", "min_xp": 12000, "description": "A benchmark competitor in the Digital Club."},
]
PROGRESSION_SOLVE_ACHIEVEMENTS = {
    1: "First flag captured",
    5: "Five challenges solved",
    10: "Ten challenges solved",
    25: "Twenty-five challenges solved",
}
CONFIGURED_COMPETITION_SLUG = os.environ.get("CONFIGURED_COMPETITION_SLUG", "kiut-cyber-competition")

# --- Notification SSE stream -------------------------------------------------
# One ASGI worker is the current Render deployment. Increase stream limits
# only with the worker capacity and proxy timeout budget in mind.
NOTIFICATION_STREAM_DURATION_SECONDS = env_int("NOTIFICATION_STREAM_DURATION_SECONDS", 300)
NOTIFICATION_STREAM_HEARTBEAT_SECONDS = env_int("NOTIFICATION_STREAM_HEARTBEAT_SECONDS", 15)
NOTIFICATION_STREAM_SESSION_CHECK_SECONDS = env_int("NOTIFICATION_STREAM_SESSION_CHECK_SECONDS", 15)
NOTIFICATION_STREAM_MAX_CONNECTIONS_PER_USER = env_int("NOTIFICATION_STREAM_MAX_CONNECTIONS_PER_USER", 4)
NOTIFICATION_STREAM_MAX_CONNECTIONS = env_int("NOTIFICATION_STREAM_MAX_CONNECTIONS", 500)
NOTIFICATION_STREAM_QUEUE_SIZE = env_int("NOTIFICATION_STREAM_QUEUE_SIZE", 128)
# Public frontend origin encoded in certificate verification QR codes.
CERTIFICATE_PUBLIC_BASE_URL = os.environ.get("CERTIFICATE_PUBLIC_BASE_URL", "http://127.0.0.1:5173").strip().rstrip("/")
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
