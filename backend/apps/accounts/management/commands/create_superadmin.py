"""Bootstrap the first Super Administrator. MFA is enrolled on first login."""

import getpass
import os
import secrets
import string

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import RoleAssignment, User
from apps.accounts.roles import RoleName
from apps.audit import services as audit


def generate_temporary_password(length: int = 20) -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%*-_"
    while True:
        password = "".join(secrets.choice(alphabet) for _ in range(length))
        if (
            any(c.isupper() for c in password)
            and any(c.islower() for c in password)
            and any(c.isdigit() for c in password)
            and any(c in "!@#$%*-_" for c in password)
        ):
            return password


class Command(BaseCommand):
    help = "Create a Super Administrator account. The account must enrol TOTP MFA at first login."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--username", default="")
        parser.add_argument("--full-name", default="Super Administrator")
        parser.add_argument(
            "--generate-password",
            action="store_true",
            help="Generate a secure temporary password and print it once to this terminal.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        email = options["email"].strip().lower()
        full_name = options["full_name"].strip()
        username = options["username"].strip()
        if User.objects.filter(email=email).exists():
            raise CommandError("A user with this email already exists.")
        if username:
            from apps.accounts import usernames

            errors = usernames.username_errors(username)
            if errors:
                raise CommandError(errors[0])
            if User.objects.filter(username__iexact=username).exists():
                raise CommandError("A user with this username already exists.")
        generated = bool(options.get("generate_password"))
        if generated:
            password = generate_temporary_password()
        else:
            password = os.environ.get("KIUT_ADMIN_PASSWORD") or getpass.getpass("Admin password: ")
        from django.contrib.auth.password_validation import validate_password
        from django.core.exceptions import ValidationError as DjangoValidationError

        try:
            validate_password(password, user=User(email=email, username=username, full_name=full_name))
        except DjangoValidationError as exc:
            raise CommandError(" ".join(exc.messages))
        user = User.objects.create_user(
            email=email,
            password=password,
            username=username or None,
            full_name=full_name,
            account_category=User.AccountCategory.ADMINISTRATOR,
            account_status=User.AccountStatus.ACTIVE,
            consent_accepted=True,
            is_active=True,
            is_staff=True,
            is_superuser=True,
            must_change_password=generated,
        )
        RoleAssignment.objects.create(
            user=user,
            role=RoleName.SUPER_ADMINISTRATOR,
            granted_by=None,
            reason="Initial Super Administrator created by management command",
        )
        audit.record(
            actor=None,
            action_code="admin.role_assigned",
            target_type="user",
            target_id=user.pk,
            reason="Initial Super Administrator created by management command",
            after={"role": str(RoleName.SUPER_ADMINISTRATOR)},
        )
        self.stdout.write(self.style.SUCCESS(f"Super Administrator created: {user.email}"))
        if generated:
            self.stdout.write(
                "Temporary password (shown once; do not save in logs or repository; mandatory change on first login):"
            )
            self.stdout.write(password)
        self.stdout.write("The first login requires MFA enrolment with an authenticator app.")
