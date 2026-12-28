#!/usr/bin/env bash
set -euo pipefail

export DJANGO_SETTINGS_MODULE="${DJANGO_SETTINGS_MODULE:-config.settings.production}"

# Install the pinned application dependencies.
python -m pip install -r requirements.txt

# Validate the production configuration and run Django deployment checks.
python manage.py check
python manage.py check --deploy --fail-level ERROR

# Apply migrations once during the build. Do not run makemigrations here.
python manage.py migrate --noinput

# Ensure the approved competition record and institutions exist. This command is
# idempotent, preserves existing records and never creates challenges or users.
python manage.py initialize_competition

# Create any missing built-in challenges for the deployed competition. This is
# create-only: existing challenges, custom challenges, flags, states, hints and
# attachments are preserved, and stale records are never removed during deploy.
python manage.py seed_challenges --create-only
