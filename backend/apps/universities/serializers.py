from rest_framework import serializers

from apps.accounts.serializers import RejectUnknownFieldsMixin
from apps.universities.models import University


class UniversityWriteSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    name = serializers.CharField(max_length=150)
    short_name = serializers.CharField(max_length=30)
    type = serializers.ChoiceField(choices=University.Type.choices, required=False, default=University.Type.OTHER)
    active = serializers.BooleanField(required=False, default=True)

    def validate_name(self, value):
        cleaned = " ".join((value or "").split())
        if not cleaned:
            raise serializers.ValidationError("Enter the university name.")
        return cleaned

    def validate_short_name(self, value):
        cleaned = "".join((value or "").split()).upper()
        if not cleaned:
            raise serializers.ValidationError("Enter a short name or code.")
        return cleaned


class UniversityPatchSerializer(UniversityWriteSerializer):
    name = serializers.CharField(max_length=150, required=False)
    short_name = serializers.CharField(max_length=30, required=False)
    type = serializers.ChoiceField(choices=University.Type.choices, required=False)
    active = serializers.BooleanField(required=False)


class AllocationUpdateSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    competitor_limit = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    guest_limit = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    force = serializers.BooleanField(required=False, default=False)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def validate(self, attrs):
        if "competitor_limit" not in attrs and "guest_limit" not in attrs:
            raise serializers.ValidationError("Provide competitor_limit or guest_limit.")
        return attrs
