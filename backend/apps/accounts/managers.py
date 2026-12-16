from django.contrib.auth.base_user import BaseUserManager


class UserManager(BaseUserManager):
    use_in_migrations = True

    def normalize_email(self, email: str) -> str:
        return (email or "").strip().lower()

    def create_user(self, email: str, password: str | None = None, **extra_fields):
        email = self.normalize_email(email)
        if not email:
            raise ValueError("An email address is required.")
        user = self.model(email=email, **extra_fields)
        if password:
            user.set_password(password)
        else:
            user.set_unusable_password()
        user.save(using=self._db)
        return user

    def create_superuser(self, email: str, password: str | None = None, **extra_fields):
        extra_fields.setdefault("full_name", "Administrator")
        extra_fields.setdefault("account_category", "ADMINISTRATOR")
        extra_fields.setdefault("account_status", "ACTIVE")
        extra_fields.setdefault("consent_accepted", True)
        user = self.create_user(email, password, **extra_fields)
        return user
