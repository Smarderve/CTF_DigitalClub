from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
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


class RegisterSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    event = serializers.SlugField(max_length=80)
    audience = serializers.ChoiceField(choices=["COMPETITOR", "GUEST"])
    full_name = serializers.CharField(max_length=150)
    username = serializers.CharField(max_length=30)
    email = serializers.EmailField(max_length=254)
    password = serializers.CharField(write_only=True, max_length=1024, trim_whitespace=False)
    password_confirm = serializers.CharField(write_only=True, max_length=1024, trim_whitespace=False)
    university = serializers.PrimaryKeyRelatedField(
        queryset=University.objects.filter(active=True), error_messages={"does_not_exist": "Choose an active university."}
    )
    registration_number = serializers.CharField(max_length=64)
    college_id_image = serializers.FileField(write_only=True)
    consent = serializers.BooleanField()

    def validate_email(self, value):
        return value.strip().lower()

    def validate_username(self, value):
        cleaned = usernames.normalize_username(value)
        errors = usernames.username_errors(cleaned)
        if errors:
            raise serializers.ValidationError(errors)
        return cleaned

    def validate_full_name(self, value):
        value = " ".join(value.split())
        if not value:
            raise serializers.ValidationError("Enter your full name.")
        return value

    def validate_registration_number(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Enter your student ID or college registration number.")
        return cleaned

    def validate(self, attrs):
        if attrs["password"] != attrs["password_confirm"]:
            raise serializers.ValidationError({"password_confirm": ["The passwords do not match."]})
        if not attrs.get("consent"):
            raise serializers.ValidationError({"consent": ["You must accept the privacy notice and consent to register."]})

        candidate = User(
            email=attrs["email"],
            username=attrs.get("username", ""),
            full_name=attrs["full_name"],
            university=attrs["university"],
            account_category=attrs["audience"],
        )
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)})
        return attrs


class LoginSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    identifier = serializers.CharField(max_length=254)
    password = serializers.CharField(max_length=1024, trim_whitespace=False)

    def validate_identifier(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("Enter your username or email address.")
        return cleaned.lower()


class PublicListingPreferenceSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    public_listing_opt_out = serializers.BooleanField()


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
