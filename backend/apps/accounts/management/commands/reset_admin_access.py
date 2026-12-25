"""Authorized administrator recovery: reset broken MFA and optionally issue a temporary password.

This command is intended for an authorised operator run against an explicit
database. It never deletes an account, role history, audit records or
competition activity. It clears the stored MFA secret and recovery codes so
the administrator must enrol a fresh authenticator at the next login. With
--generate-password it also sets a securely generated temporary password that
must be changed on first login.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction

from apps.accounts.management.commands.create_superadmin import generate_temporary_password
from apps.accounts.models import RoleAssignment, User
from apps.accounts.roles import RoleName
from apps.audit import services as audit


class Command(BaseCommand):
    help = (
        "Authorized administrator recovery. Clears broken MFA configuration and can generate "
        "a temporary password with a mandatory password change on first login. "
        "Never deletes accounts or history."
    )

    def add_arguments(self, parser):
        parser.add_argument("--username", default="", help="Administrator username.")
        parser.add_argument("--email", default="", help="Administrator email address.")
        parser.add_argument(
            "--generate-password",
            action="store_true",
            help="Generate a strong temporary password (shown once) and require a password change.",
        )
        parser.add_argument(
            "--confirm",
            action="store_true",
            help="Confirm this authorized recovery action against the configured database.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        username = (options.get("username") or "").strip()
        email = (options.get("email") or "").strip().lower()
        if bool(username) == bool(email):
            raise CommandError("Provide exactly one of --username or --email.")
        if not options["confirm"]:
            raise CommandError(
                "This clears administrator MFA and may reset the password. Re-run with --confirm."
            )

        if username:
            user = User.objects.filter(username__iexact=username).first()
        else:
            user = User.objects.filter(email__iexact=email).first()
        if user is None:
            raise CommandError("Administrator account not found.")
        if not user.is_administrator:
            raise CommandError("The requested account is not an administrator. Refusing to reset it.")

        generated = bool(options["generate_password"])
        active_roles = set(
            RoleAssignment.objects.filter(user=user, revoked_at__isnull=True).values_list("role", flat=True)
        )
        user.is_staff = True
        if RoleName.SUPER_ADMINISTRATOR in active_roles:
            user.is_superuser = True
        user.mfa_secret_encrypted = ""
        user.mfa_enabled = False
        user.mfa_confirmed_at = None
        user.mfa_recovery_codes = []
        update_fields = [
            "is_staff",
            "is_superuser",
            "mfa_secret_encrypted",
            "mfa_enabled",
            "mfa_confirmed_at",
            "mfa_recovery_codes",
            "updated_at",
        ]
        temporary_password = ""
        if generated:
            temporary_password = generate_temporary_password()
            user.set_password(temporary_password)
            user.must_change_password = True
            update_fields.extend(["password", "must_change_password"])
        user.save(update_fields=update_fields)
        user.clear_permission_cache()

        database_name = str(connection.settings_dict.get("NAME") or "")
        audit.record(
            actor=None,
            action_code="admin.access_reset",
            target_type="user",
            target_id=user.pk,
            reason="Authorized administrator recovery command",
            after={
                "username": user.username,
                "mfa_reset": True,
                "password_reset": generated,
                "must_change_password": bool(user.must_change_password),
            },
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"Administrator access reset for {user.username} <{user.email}> on database {database_name}. "
                "MFA is cleared; the next login starts authenticator enrolment."
            )
        )
        if generated:
            self.stdout.write(
                "Temporary password (shown once; do not save in logs or repository; mandatory change on first login):"
            )
            self.stdout.write(temporary_password)
