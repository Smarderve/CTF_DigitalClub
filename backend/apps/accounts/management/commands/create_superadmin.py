"""Bootstrap the first Super Administrator. MFA is enrolled on first login."""

import getpass
import os

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.accounts.models import RoleAssignment, User
from apps.accounts.roles import RoleName
from apps.audit import services as audit


class Command(BaseCommand):
    help = "Create a Super Administrator account. The account must enrol TOTP MFA at first login."

    def add_arguments(self, parser):
        parser.add_argument("--email", required=True)
        parser.add_argument("--username", default="")
        parser.add_argument("--full-name", default="Super Administrator")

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
        password = os.environ.get("KIUT_ADMIN_PASSWORD") or getpass.getpass("Admin password: ")
        if len(password) < 12:
            raise CommandError("Use a password of at least 12 characters.")
        user = User.objects.create_user(
            email=email,
            password=password,
            username=username or None,
            full_name=full_name,
            account_category=User.AccountCategory.ADMINISTRATOR,
            account_status=User.AccountStatus.ACTIVE,
            consent_accepted=True,
            is_active=True,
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
        self.stdout.write("The first login requires MFA enrolment with an authenticator app.")
