"""Local-development administrator bootstrap.

This command is deliberately restricted to SQLite databases in DEBUG mode.
It creates or resets the local ``admin`` account to the documented weak
development credentials (``admin`` / ``admin``), clears any broken MFA state,
and leaves the account ready to complete authenticator enrolment on first
login. It never deletes the account or its audit and competition history.
"""

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from apps.accounts.models import RoleAssignment, User
from apps.accounts.roles import RoleName
from apps.audit import services as audit

LOCAL_ADMIN_USERNAME = "admin"
LOCAL_ADMIN_PASSWORD = "admin"


class Command(BaseCommand):
    help = (
        "Create or reset the LOCAL DEVELOPMENT administrator (admin/admin), "
        "mark it staff and superuser, and clear MFA so first login enrols an authenticator. "
        "Refuses to run outside local SQLite development."
    )

    def add_arguments(self, parser):
        parser.add_argument("--email", default="admin@example.ac.tz")
        parser.add_argument("--full-name", default="Platform Administrator")
        parser.add_argument("--yes", action="store_true", help="Confirm the local administrator reset.")

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEBUG or connection.vendor != "sqlite":
            raise CommandError(
                "bootstrap_local_admin is allowed only in local development with SQLite. "
                "Use create_superadmin or reset_admin_access for other environments."
            )
        if not options["yes"]:
            raise CommandError(
                "This resets the local admin password and clears its MFA. Re-run with --yes to confirm."
            )

        email = (options["email"] or "admin@example.ac.tz").strip().lower()
        full_name = (options["full_name"] or "Platform Administrator").strip()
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
        if not user.full_name:
            user.full_name = full_name
        user.account_category = User.AccountCategory.ADMINISTRATOR
        user.account_status = User.AccountStatus.ACTIVE
        user.is_active = True
        user.is_staff = True
        user.is_superuser = True
        user.must_change_password = False
        # Always generate a fresh local development password hash.
        user.set_password(LOCAL_ADMIN_PASSWORD)
        # Clear stale or inaccessible MFA so the next login starts enrolment.
        user.mfa_secret_encrypted = ""
        user.mfa_enabled = False
        user.mfa_confirmed_at = None
        user.mfa_recovery_codes = []
        user.save()

        if not RoleAssignment.objects.filter(
            user=user, role=RoleName.SUPER_ADMINISTRATOR, revoked_at__isnull=True
        ).exists():
            RoleAssignment.objects.create(
                user=user,
                role=RoleName.SUPER_ADMINISTRATOR,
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
                "password_reset": True,
            },
        )
        action = "created" if created else "reset"
        self.stdout.write(
            self.style.SUCCESS(
                f"Local development administrator {action}: username=admin "
                f"(email={user.email}, id={user.pk}). Password is stored as a hash. "
                "MFA is cleared; the next login will show authenticator enrolment."
            )
        )
