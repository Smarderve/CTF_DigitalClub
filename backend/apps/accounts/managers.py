import re

from django.contrib.auth.base_user import BaseUserManager

from apps.accounts.usernames import normalize_username


class UserManager(BaseUserManager):
    use_in_migrations = True

    def normalize_email(self, email: str) -> str:
        return (email or "").strip().lower()

    def _fallback_username(self, email: str) -> str:
        base = re.sub(r"[^a-z0-9_]", "", email.split("@", 1)[0].lower())
        if len(base) < 3:
            base = "user"
        base = base[:22]
        candidate = base
        counter = 1
        while self.model.objects.filter(username__iexact=candidate).exists():
            counter += 1
            candidate = f"{base}_{counter}"[:30]
        return candidate

    def create_user(self, email: str, password: str | None = None, **extra_fields):
        email = self.normalize_email(email)
        if not email:
            raise ValueError("An email address is required.")
        if not extra_fields.get("username"):
            extra_fields["username"] = self._fallback_username(email)
        else:
            extra_fields["username"] = normalize_username(extra_fields["username"])
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str | None = None, **extra_fields):
        if extra_fields.get("is_staff") is False or extra_fields.get("is_superuser") is False:
            raise ValueError("Superusers must have is_staff=True and is_superuser=True.")
        extra_fields.setdefault("full_name", "Administrator")
        extra_fields.setdefault("account_category", "ADMINISTRATOR")
        extra_fields.setdefault("account_status", "ACTIVE")
        extra_fields.setdefault("consent_accepted", True)
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        user = self.create_user(email, password, **extra_fields)
        return user
