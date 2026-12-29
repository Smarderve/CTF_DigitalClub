"""Test settings: local SQLite database, same security code as development."""

import os
import tempfile

from .base import *  # noqa: F401,F403

DEBUG = False
# Tests keep the production-like approval policy unless a test overrides it.
DEVELOPMENT_MODE = False
SECRET_KEY = "test-secret-key-not-for-production-use-0123456789abcdef"
ALLOWED_HOSTS = ["testserver", "localhost", "127.0.0.1"]
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": ":memory:",
        "TEST": {"NAME": os.path.join(tempfile.gettempdir(), f"kiut_ctf_test_{os.getpid()}.sqlite3")},
        "OPTIONS": {"timeout": 20},
    }
}
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]
# Use a real Argon2 hash for hashing tests, but lower cost is not needed:
# Django's Argon2 defaults are fast enough for this small test suite.
MEDIA_ROOT = os.path.join(tempfile.gettempdir(), f"kiut_ctf_test_media_{os.getpid()}")
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
LOGIN_MAX_FAILURES = 5
LOGIN_FAILURE_WINDOW_SECONDS = 900
LOGIN_LOCKOUT_SECONDS = 900
SESSION_IDLE_TIMEOUT_SECONDS = 12 * 60 * 60
SESSION_COOKIE_AGE = 12 * 60 * 60
# Keep shared cache state from blocking unrelated tests. Throttle regression
# tests override these rates and clear the cache explicitly.
REST_FRAMEWORK = {
    **REST_FRAMEWORK,  # noqa: F405
    "DEFAULT_THROTTLE_RATES": {
        scope: "10000/minute" for scope in REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]  # noqa: F405
    },
}
