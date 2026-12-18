#!/usr/bin/env python
import os
import sys


def main():
    default_settings = "config.settings.production" if os.environ.get("VERCEL") or os.environ.get("RENDER") else "config.settings.development"
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", default_settings)
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Django is not installed. Activate the virtual environment and install backend/requirements.txt."
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == "__main__":
    main()
