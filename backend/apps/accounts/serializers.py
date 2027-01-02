import re

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import validate_email
from rest_framework import serializers

from apps.accounts import usernames
from apps.accounts.models import User
from apps.accounts.roles import PermissionCode, RoleName
from apps.universities.models import University


class RejectUnknownFieldsMixin:
    """Reject client fields that are not in the approved contract."""

    def to_internal_value(self, data):
        if isinstance(data, dict):
            unknown = sorted(set(data.keys()) - set(self.fields.keys()))
            if unknown:
                raise serializers.ValidationError(
                    {"non_field_errors": [f"Unexpected field(s): {', '.join(unknown)}"]}
                )
        return super().to_internal_value(data)


PHONE_NUMBER_RE = re.compile(r"^\+?[0-9][0-9\s().-]{6,24}$")


def normalize_phone_number(value: str) -> str:
    """Normalise an accepted phone number to compact E.164 form."""
    cleaned = " ".join((value or "").split())
    if not PHONE_NUMBER_RE.match(cleaned):
        raise serializers.ValidationError("Enter a valid phone number with country code.")
    digits = re.sub(r"\D", "", cleaned)
    if digits.startswith("00"):
        digits = digits[2:]
    if not re.fullmatch(r"[1-9]\d{7,14}", digits):
        raise serializers.ValidationError("Enter a valid phone number with country code.")
    return f"+{digits}"


class RegisterSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    first_name = serializers.CharField(max_length=150)
    last_name = serializers.CharField(max_length=150)
    username = serializers.CharField(max_length=30)
    email = serializers.EmailField(max_length=254)
    phone_number = serializers.CharField(max_length=32)
    gender = serializers.ChoiceField(
        choices=User.Gender.choices, required=False, default=User.Gender.RATHER_NOT_SAY
    )
    password = serializers.CharField(write_only=True, max_length=1024, trim_whitespace=False)
    password_confirm = serializers.CharField(write_only=True, max_length=1024, trim_whitespace=False)
    university = serializers.PrimaryKeyRelatedField(
        queryset=University.objects.filter(active=True),
        required=False,
        allow_null=True,
        error_messages={"does_not_exist": "Choose an active university."},
    )
    other_university = serializers.CharField(max_length=150, required=False, allow_blank=True)
    audience = serializers.ChoiceField(choices=["COMPETITOR", "GUEST"])
    consent = serializers.BooleanField()

    def validate_email(self, value):
        return value.strip().lower()

    def validate_first_name(self, value):
        cleaned = " ".join((value or "").split())
        if not cleaned:
            raise serializers.ValidationError("Enter your first name.")
        return cleaned

    def validate_last_name(self, value):
        cleaned = " ".join((value or "").split())
        if not cleaned:
            raise serializers.ValidationError("Enter your last name.")
        return cleaned

    def validate_username(self, value):
        cleaned = usernames.normalize_username(value)
        errors = usernames.username_errors(cleaned)
        if errors:
            raise serializers.ValidationError(errors)
        return cleaned

    def validate_phone_number(self, value):
        return normalize_phone_number(value)

    def validate_other_university(self, value):
        return " ".join((value or "").split())

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError({"password_confirm": ["The passwords do not match."]})
        if not attrs.get("consent"):
            raise serializers.ValidationError({"consent": ["You must accept the privacy notice and consent to register."]})

        university = attrs.get("university")
        other_university = attrs.get("other_university", "")
        if bool(university) == bool(other_university):
            raise serializers.ValidationError(
                {"university": ["Choose a university, or choose Other and enter its name."]}
            )

        candidate = User(
            email=attrs["email"],
            username=attrs.get("username", ""),
            full_name=f"{attrs['first_name']} {attrs['last_name']}",
            university=university,
            account_category=attrs["audience"],
        )
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs


class LoginSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    identifier = serializers.CharField(
        max_length=254,
        error_messages={
            "required": "Enter your username or email address.",
            "blank": "Enter your username or email address.",
        },
    )
    password = serializers.CharField(
        max_length=1024,
        trim_whitespace=False,
        error_messages={
            "required": "Enter your password.",
            "blank": "Enter your password.",
        },
    )

    def validate_identifier(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Enter your username or email address.")
        if "@" in cleaned:
            try:
                validate_email(cleaned)
            except DjangoValidationError:
                raise serializers.ValidationError("Enter a valid email address.")
        return cleaned.lower()


class PublicListingPreferenceSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    public_listing_opt_out = serializers.BooleanField()


class ProfileUpdateSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    first_name = serializers.CharField(max_length=150, required=False)
    last_name = serializers.CharField(max_length=150, required=False)
    username = serializers.CharField(max_length=30, required=False)
    email = serializers.EmailField(max_length=254, required=False)
    phone_number = serializers.CharField(max_length=32, required=False)
    current_password = serializers.CharField(
        write_only=True, max_length=1024, trim_whitespace=False, required=False
    )
    gender = serializers.ChoiceField(choices=User.Gender.choices, required=False)
    university = serializers.PrimaryKeyRelatedField(
        queryset=University.objects.filter(active=True),
        required=False,
        allow_null=True,
        error_messages={"does_not_exist": "Choose an active university."},
    )
    other_university = serializers.CharField(max_length=150, required=False, allow_blank=True)

    def validate_first_name(self, value):
        cleaned = " ".join((value or "").split())
        if not cleaned:
            raise serializers.ValidationError("Enter your first name.")
        return cleaned

    def validate_last_name(self, value):
        cleaned = " ".join((value or "").split())
        if not cleaned:
            raise serializers.ValidationError("Enter your last name.")
        return cleaned

    def validate_email(self, value):
        cleaned = (value or "").strip().lower()
        user = self.context.get("user")
        if user is not None and User.objects.filter(email__iexact=cleaned).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("An account with this email address already exists.")
        return cleaned

    def validate_username(self, value):
        cleaned = usernames.normalize_username(value)
        errors = usernames.username_errors(cleaned)
        if errors:
            raise serializers.ValidationError(errors)
        user = self.context.get("user")
        if user is not None and User.objects.filter(username__iexact=cleaned).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("Username is already taken.")
        return cleaned

    def validate_phone_number(self, value):
        return normalize_phone_number(value)

    def validate_other_university(self, value):
        return " ".join((value or "").split())

    def validate(self, attrs):
        if "university" in attrs or "other_university" in attrs:
            raise serializers.ValidationError(
                {"university": ["Your university cannot be changed after registration."]}
            )
        user = self.context.get("user")
        if user is not None and "email" in attrs:
            if attrs["email"] != (user.email or "").strip().lower() and not attrs.get("current_password"):
                raise serializers.ValidationError(
                    {"current_password": ["Enter your current password to change your email address."]}
                )
        return attrs


class MfaVerifySerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    challenge_token = serializers.CharField(max_length=1024)
    code = serializers.CharField(max_length=16, required=False, allow_blank=True)
    recovery_code = serializers.CharField(max_length=64, required=False, allow_blank=True)

    def validate(self, attrs):
        if not attrs.get("code") and not attrs.get("recovery_code"):
            raise serializers.ValidationError({"code": ["Enter a verification code."]})
        return attrs


class MfaEnrollSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    challenge_token = serializers.CharField(max_length=1024)


class MfaEnrollConfirmSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    challenge_token = serializers.CharField(max_length=1024)
    code = serializers.CharField(max_length=16)

    def validate_code(self, value):
        cleaned = value.strip().replace(" ", "")
        if not cleaned.isdigit() or len(cleaned) != 6:
            raise serializers.ValidationError("Enter the 6-digit code from your authenticator app.")
        return cleaned


class PasswordChangeSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    current_password = serializers.CharField(max_length=1024, trim_whitespace=False)
    new_password = serializers.CharField(max_length=1024, trim_whitespace=False)
    new_password_confirm = serializers.CharField(max_length=1024, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["new_password"] != attrs["new_password_confirm"]:
            raise serializers.ValidationError({"new_password_confirm": ["The passwords do not match."]})
        return attrs


class AccessGrantSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    user_id = serializers.IntegerField()
    role = serializers.ChoiceField(choices=RoleName.choices, required=False, allow_null=True)
    permission_code = serializers.ChoiceField(choices=PermissionCode.choices, required=False, allow_null=True)
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate(self, attrs):
        role = attrs.get("role")
        code = attrs.get("permission_code")
        if bool(role) == bool(code):
            raise serializers.ValidationError("Provide either a role or a permission_code.")
        return attrs


class AccessRevokeSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    user_id = serializers.IntegerField()
    role = serializers.ChoiceField(choices=RoleName.choices, required=False, allow_null=True)
    permission_code = serializers.ChoiceField(choices=PermissionCode.choices, required=False, allow_null=True)
    reason = serializers.CharField(max_length=255, required=False, allow_blank=True)

    def validate(self, attrs):
        role = attrs.get("role")
        code = attrs.get("permission_code")
        if bool(role) == bool(code):
            raise serializers.ValidationError("Provide either a role or a permission_code.")
        return attrs


class ForgotPasswordSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    identifier = serializers.CharField(
        max_length=254,
        error_messages={
            "required": "Enter your email address or username.",
            "blank": "Enter your email address or username.",
        },
    )

    def validate_identifier(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Enter your email address or username.")
        return cleaned


class ResetPasswordSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    token = serializers.CharField(max_length=512, trim_whitespace=True)
    new_password = serializers.CharField(max_length=1024, trim_whitespace=False)
    new_password_confirm = serializers.CharField(max_length=1024, trim_whitespace=False)

    def validate(self, attrs):
        if attrs["new_password"] != attrs["new_password_confirm"]:
            raise serializers.ValidationError({"new_password_confirm": ["The passwords do not match."]})
        return attrs


class EmailVerificationConfirmSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    token = serializers.CharField(max_length=512, trim_whitespace=True)


class AccountDeactivateSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    current_password = serializers.CharField(max_length=1024, trim_whitespace=False)
    confirm = serializers.BooleanField()


class AccountDeleteSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    current_password = serializers.CharField(max_length=1024, trim_whitespace=False)
    confirm = serializers.BooleanField()


class MfaRecoveryCodesSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    current_password = serializers.CharField(max_length=1024, trim_whitespace=False)
