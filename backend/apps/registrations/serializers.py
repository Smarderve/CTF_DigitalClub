from rest_framework import serializers

from apps.accounts.serializers import RejectUnknownFieldsMixin
from apps.registrations.models import Registration, RegistrationVerification


class RegistrationCreateSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    event = serializers.SlugField(max_length=80)


class VerificationCreateSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    verification_type = serializers.ChoiceField(choices=RegistrationVerification.VerificationType.choices)
    outcome = serializers.ChoiceField(choices=RegistrationVerification.Outcome.choices)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=2000)


class DecisionSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    decision = serializers.ChoiceField(choices=Registration.Decision.choices)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def validate(self, attrs):
        if attrs["decision"] == Registration.Decision.REJECTED and not (attrs.get("reason") or "").strip():
            raise serializers.ValidationError({"reason": ["A reason is required when rejecting an application."]})
        return attrs


class ExtensionSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    reason = serializers.CharField(max_length=500)

    def validate_reason(self, value):
        cleaned = (value or "").strip()
        if not cleaned:
            raise serializers.ValidationError("A reason is required to extend a reservation.")
        return cleaned


class CancellationSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)
