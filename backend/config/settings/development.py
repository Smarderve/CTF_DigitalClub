"""Development settings.

Defaults are safe for local use only. Override values in backend/.env.
"""

from .base import *  # noqa: F401,F403

DEBUG = env_bool("DJANGO_DEBUG", True)  # noqa: F405

if not SECRET_KEY:  # noqa: F405
    SECRET_KEY = "dev-only-insecure-secret-key-change-in-env"

if not DEBUG:
    raise ValueError("config.settings.development must not run with DJANGO_DEBUG=false. Use production settings.")
