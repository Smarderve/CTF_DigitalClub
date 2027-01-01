from django.contrib.auth.base_user import AbstractBaseUser
from django.db import IntegrityError, models, transaction
from django.db.models import Q
from django.db.models.functions import Lower
from django.utils import timezone

from apps.accounts.managers import UserManager
from apps.accounts.roles import ROLE_BUNDLES, PermissionCode, RoleName
from apps.accounts.usernames import normalize_username


def normalize_registration_number(value: str) -> str:
    return "".join((value or "").strip().upper().split())


class User(AbstractBaseUser):
    class AccountCategory(models.TextChoices):
        COMPETITOR = "COMPETITOR", "Competitor"
        GUEST = "GUEST", "Guest"
        ADMINISTRATOR = "ADMINISTRATOR", "Administrator"

    class AccountStatus(models.TextChoices):
        PENDING_VERIFICATION = "PENDING_VERIFICATION", "Pending verification"
        ACTIVE = "ACTIVE", "Active"
        SUSPENDED = "SUSPENDED", "Suspended"
        DEACTIVATED = "DEACTIVATED", "Deactivated"

    class Gender(models.TextChoices):
        MALE = "MALE", "Male"
        FEMALE = "FEMALE", "Female"
        RATHER_NOT_SAY = "RATHER_NOT_SAY", "Rather not say"

    email = models.EmailField(max_length=254, unique=True)
    username = models.CharField(max_length=30, unique=True)
    first_name = models.CharField(max_length=150, blank=True, default="")
    last_name = models.CharField(max_length=150, blank=True, default="")
    full_name = models.CharField(max_length=150)
    phone_number = models.CharField(max_length=32, blank=True, default="")
    gender = models.CharField(
        max_length=20, choices=Gender.choices, default=Gender.RATHER_NOT_SAY
    )
    profile_photo = models.FileField(
        upload_to="private/profile_photos/%Y/%m/", blank=True, default=""
    )
    # Stable catalog identifier for the account's default silhouette avatar.
    # Assigned once and kept as the fallback while a profile photo is present.
    avatar_variant = models.CharField(max_length=96, null=True, blank=True, editable=False)
    account_category = models.CharField(
        max_length=16, choices=AccountCategory.choices, default=AccountCategory.COMPETITOR
    )
    account_status = models.CharField(
        max_length=24, choices=AccountStatus.choices, default=AccountStatus.ACTIVE
    )
    university = models.ForeignKey(
        "universities.University",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="users",
    )
    registration_number = models.CharField(max_length=64, blank=True, default="")
    registration_number_normalized = models.CharField(max_length=64, blank=True, default="")
    consent_accepted = models.BooleanField(default=False)
    consent_accepted_at = models.DateTimeField(null=True, blank=True)
    consent_version = models.CharField(max_length=20, blank=True, default="")
    public_listing_opt_out = models.BooleanField(default=False)
    # Set only after an approved email provider confirms ownership of the address.
    # No email provider is configured yet, so newly created accounts stay unverified.
    email_verified_at = models.DateTimeField(null=True, blank=True)
    is_anonymized = models.BooleanField(default=False)
    onboarding_challenger_completed_at = models.DateTimeField(null=True, blank=True)
    onboarding_guest_completed_at = models.DateTimeField(null=True, blank=True)
    # Versioned, role-scoped walkthrough state. Contains no sensitive data.
    onboarding_tours = models.JSONField(default=dict, blank=True)

    # MFA (administrator accounts). The TOTP secret is stored encrypted.
    mfa_secret_encrypted = models.TextField(blank=True, default="")
    mfa_enabled = models.BooleanField(default=False)
    mfa_confirmed_at = models.DateTimeField(null=True, blank=True)
    mfa_recovery_codes = models.JSONField(default=list, blank=True)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    is_superuser = models.BooleanField(default=False)
    must_change_password = models.BooleanField(default=False)
    last_login_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["full_name"]

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["university", "registration_number_normalized"],
                condition=Q(account_category="COMPETITOR")
                & ~Q(registration_number_normalized=""),
                name="uniq_competitor_number_per_university",
            ),
            models.CheckConstraint(
                condition=(
                    ~Q(account_category="COMPETITOR")
                    | Q(is_anonymized=True)
                    | Q(university__isnull=False)
                ),
                name="competitor_requires_university",
            ),
            models.UniqueConstraint(
                Lower("username"),
                name="uniq_username_case_insensitive",
            ),
            models.UniqueConstraint(
                Lower("email"),
                name="uniq_email_case_insensitive",
            ),
            models.UniqueConstraint(
                fields=["avatar_variant"],
                condition=Q(avatar_variant__isnull=False),
                name="uniq_avatar_variant",
            ),
        ]

    def __str__(self):
        return self.email

    def save(self, *args, **kwargs):
        self.email = (self.email or "").strip().lower()
        if self.username:
            self.username = normalize_username(self.username)
        self.registration_number_normalized = normalize_registration_number(self.registration_number)
        if self.avatar_variant:
            super().save(*args, **kwargs)
            return

        from apps.accounts import avatars

        update_fields = kwargs.get("update_fields")
        if update_fields is not None:
            update_fields = list(update_fields)
            if "avatar_variant" not in update_fields:
                update_fields.append("avatar_variant")
            kwargs["update_fields"] = update_fields

        original_pk = self.pk
        failed_candidates: set[str] = set()
        attempts = min(64, max(1, avatars.variant_count()))
        for _ in range(attempts):
            candidate = avatars.pick_available_variant(exclude=failed_candidates, user_model=type(self))
            self.avatar_variant = candidate
            try:
                with transaction.atomic():
                    super().save(*args, **kwargs)
                return
            except IntegrityError as exc:
                self.pk = original_pk
                self.avatar_variant = None
                if avatars.is_variant_collision(exc, candidate, user_model=type(self)):
                    failed_candidates.add(candidate)
                    continue
                raise
        raise avatars.AvatarVariantExhausted(
            "No unused default avatar variants remain in the catalog. Extend the catalog before creating more accounts."
        )

    def _active_role_names(self) -> set[str]:
        cache = getattr(self, "_role_names_cache", None)
        if cache is None:
            cache = set(
                RoleAssignment.objects.filter(user=self, revoked_at__isnull=True).values_list(
                    "role", flat=True
                )
            )
            self._role_names_cache = cache
        return cache

    def _active_individual_codes(self) -> set[str]:
        cache = getattr(self, "_individual_codes_cache", None)
        if cache is None:
            cache = set(
                PermissionGrant.objects.filter(user=self, revoked_at__isnull=True).values_list(
                    "permission_code", flat=True
                )
            )
            self._individual_codes_cache = cache
        return cache

    def clear_permission_cache(self) -> None:
        for attr in ("_role_names_cache", "_individual_codes_cache"):
            if hasattr(self, attr):
                delattr(self, attr)

    @property
    def is_administrator(self) -> bool:
        if self.account_category == self.AccountCategory.ADMINISTRATOR:
            return True
        return bool(self._active_role_names() or self._active_individual_codes())

    @property
    def effective_category(self) -> str:
        return (
            self.AccountCategory.ADMINISTRATOR
            if self.is_administrator
            else self.account_category
        )

    @property
    def is_email_verified(self) -> bool:
        return self.email_verified_at is not None

    @property
    def has_confirmed_mfa(self) -> bool:
        return bool(self.mfa_enabled and self.mfa_confirmed_at and self.mfa_secret_encrypted)

    def get_permission_codes(self) -> list[str]:
        codes: set[str] = set()
        for role in self._active_role_names():
            codes.update(str(code) for code in ROLE_BUNDLES.get(role, frozenset()))
        codes.update(str(code) for code in self._active_individual_codes())
        return sorted(codes)

    def has_permission(self, code: str) -> bool:
        return code in self.get_permission_codes()

    def get_session_auth_hash(self) -> str:
        return super().get_session_auth_hash()


class RoleAssignment(models.Model):
    """An active or revoked administrator role bundle held by a user."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="role_assignments")
    role = models.CharField(max_length=32, choices=RoleName.choices)
    granted_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="granted_roles"
    )
    granted_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="revoked_roles"
    )
    reason = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "role"],
                condition=Q(revoked_at__isnull=True),
                name="uniq_active_role_per_user",
            ),
            models.UniqueConstraint(
                fields=["role"],
                condition=Q(role="Super Administrator", revoked_at__isnull=True),
                name="uniq_active_super_administrator",
            ),
        ]


class PermissionGrant(models.Model):
    """An individual permission code, used for codes not in any role bundle."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="permission_grants")
    permission_code = models.CharField(max_length=64, choices=PermissionCode.choices)
    granted_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="granted_permissions"
    )
    granted_at = models.DateTimeField(default=timezone.now)
    revoked_at = models.DateTimeField(null=True, blank=True)
    revoked_by = models.ForeignKey(
        User, null=True, blank=True, on_delete=models.SET_NULL, related_name="revoked_permissions"
    )
    reason = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["id"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "permission_code"],
                condition=Q(revoked_at__isnull=True),
                name="uniq_active_permission_per_user",
            )
        ]


class PasswordResetToken(models.Model):
    """Single-use password reset token. Only a keyed hash is stored."""

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="password_reset_tokens")
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class EmailVerificationToken(models.Model):
    """Single-use email ownership token for verification or email change."""

    class Purpose(models.TextChoices):
        VERIFY = "VERIFY", "Verify current email"
        CHANGE = "CHANGE", "Verify new email for account change"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="email_verification_tokens")
    email = models.EmailField(max_length=254)
    purpose = models.CharField(max_length=16, choices=Purpose.choices, default=Purpose.VERIFY)
    token_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class LoginAttempt(models.Model):
    class Outcome(models.TextChoices):
        SUCCESS = "SUCCESS", "Success"
        INVALID_CREDENTIALS = "INVALID_CREDENTIALS", "Invalid credentials"
        LOCKED = "LOCKED", "Locked (throttled)"
        MFA_REQUIRED = "MFA_REQUIRED", "MFA required"
        MFA_FAILED = "MFA_FAILED", "MFA failed"
        INACTIVE = "INACTIVE", "Inactive account"

    identifier_hash = models.CharField(max_length=64, db_index=True)
    ip_hash = models.CharField(max_length=64, blank=True, default="", db_index=True)
    outcome = models.CharField(max_length=24, choices=Outcome.choices)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]
