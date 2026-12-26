"""Local-development administrator bootstrap.

Restricted to the explicit development environment with a local SQLite
database. It creates or repairs the known development administrator account
without deleting the account, other administrators or any participant history.

The temporary development password is supplied at run time (``--password`` or
the ``KIUT_DEV_ADMIN_PASSWORD`` environment variable). It is never stored in
source code and never printed by this command.
"""

import os

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from apps.accounts.models import PermissionGrant, RoleAssignment, User
from apps.accounts.roles import ALL_PERMISSION_CODES, PermissionCode, RoleName
from apps.audit import services as audit

LOCAL_ADMIN_USERNAME = "admin"


class Command(BaseCommand):
    help = (
        "In local development only: create or repair the development administrator "
        "(username admin, Super Administrator, active, MFA cleared). "
        "Pass --password or set KIUT_DEV_ADMIN_PASSWORD to set the password."
    )

    def add_arguments(self, parser):
        parser.add_argument("--email", default="admin@example.ac.tz")
        parser.add_argument("--full-name", default="System Administrator")
        parser.add_argument(
            "--password",
            default="",
            help="Temporary development password. Defaults to KIUT_DEV_ADMIN_PASSWORD.",
        )
        parser.add_argument(
            "--keep-password",
            action="store_true",
            help="Repair the account without changing an existing password.",
        )
        parser.add_argument("--yes", action="store_true", help="Confirm the local administrator bootstrap.")
        parser.add_argument("--event", default=None, help="Unused; kept for command compatibility.")

    @transaction.atomic
    def handle(self, *args, **options):
        # Production settings force DEBUG=False and PostgreSQL, so this command
        # cannot run against the production environment.
        if not settings.DEBUG or connection.vendor != "sqlite":
            raise CommandError(
                "bootstrap_local_admin is allowed only in local development/testing with DEBUG and SQLite. "
                "It is refused in production and on remote databases."
            )
        if not options["yes"]:
            raise CommandError(
                "This creates or repairs the local development administrator and clears its MFA. "
                "Re-run with --yes to confirm."
            )

        email = (options["email"] or "admin@example.ac.tz").strip().lower()
        full_name = (options["full_name"] or "System Administrator").strip()
        password = options["password"] or os.environ.get("KIUT_DEV_ADMIN_PASSWORD", "")
        keep_password = bool(options["keep_password"])

        user = User.objects.filter(username__iexact=LOCAL_ADMIN_USERNAME).first()
        created = False
        if user is not None:
            active_roles = set(
                RoleAssignment.objects.filter(user=user, revoked_at__isnull=True).values_list("role", flat=True)
            )
            if user.account_category != User.AccountCategory.ADMINISTRATOR and RoleName.SUPER_ADMINISTRATOR not in active_roles:
                raise CommandError(
                    "A non-administrator account already uses the username 'admin'. "
                    "Refusing to convert an existing participant account."
                )
        else:
            if User.objects.filter(email=email).exists():
                raise CommandError("A user with this email already exists. Inspect it before bootstrapping.")
            if not password:
                raise CommandError(
                    "No password supplied. Pass --password or set KIUT_DEV_ADMIN_PASSWORD."
                )
            user = User(
                username=LOCAL_ADMIN_USERNAME,
                email=email,
                full_name=full_name,
                account_category=User.AccountCategory.ADMINISTRATOR,
            )
            created = True

        user.username = LOCAL_ADMIN_USERNAME
        if created:
            user.email = email
        user.full_name = full_name
        user.account_category = User.AccountCategory.ADMINISTRATOR
        user.account_status = User.AccountStatus.ACTIVE
        user.is_active = True
        user.is_staff = True
        user.is_superuser = True
        user.must_change_password = False
        password_changed = False
        if password and not keep_password:
            # Proper hashing through the application's configured hasher.
            user.set_password(password)
            password_changed = True
        # Development has no authenticator integration. Clear any stale TOTP
        # state so it cannot block the development administrator.
        user.mfa_secret_encrypted = ""
        user.mfa_enabled = False
        user.mfa_confirmed_at = None
        user.mfa_recovery_codes = []
        user.save()

        role_created = False
        if not RoleAssignment.objects.filter(
            user=user, role=RoleName.SUPER_ADMINISTRATOR, revoked_at__isnull=True
        ).exists():
            RoleAssignment.objects.create(
                user=user,
                role=RoleName.SUPER_ADMINISTRATOR,
                granted_by=None,
                reason="Local development administrator bootstrap",
            )
            role_created = True
        # Grant any permission not covered by the role bundle (for example
        # challenge.flag, which is deliberately granted individually).
        user.clear_permission_cache()
        missing_codes = sorted(set(ALL_PERMISSION_CODES) - set(user.get_permission_codes()))
        for code in missing_codes:
            if not PermissionGrant.objects.filter(
                user=user, permission_code=code, revoked_at__isnull=True
            ).exists():
                PermissionGrant.objects.create(
                    user=user,
                    permission_code=str(code),
                    granted_by=None,
                    reason="Local development administrator bootstrap",
                )
        user.clear_permission_cache()
        audit.record(
            actor=user,
            action_code="admin.local_bootstrap",
            target_type="user",
            target_id=user.pk,
            reason="Local development administrator bootstrap",
            after={
                "username": user.username,
                "role": str(RoleName.SUPER_ADMINISTRATOR),
                "is_staff": True,
                "is_superuser": True,
                "mfa_reset": True,
                "password_reset": password_changed,
            },
        )
        action = "created" if created else "repaired"
        self.stdout.write(
            self.style.SUCCESS(
                f"Local development administrator {action}: username=admin "
                f"(email={user.email}, id={user.pk}, full_name={user.full_name}). "
                f"Role Super Administrator{' added' if role_created else ' present'}. "
                f"Password was {'updated' if password_changed else 'kept'}. MFA cleared."
            )
        )
