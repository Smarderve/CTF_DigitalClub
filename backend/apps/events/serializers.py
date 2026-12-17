from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from rest_framework import serializers

from apps.accounts.models import User
from apps.accounts.serializers import RejectUnknownFieldsMixin
from apps.events.models import Event


class EventWriteSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    name = serializers.CharField(max_length=150)
    slug = serializers.SlugField(max_length=80, required=False, allow_blank=True)
    description = serializers.CharField(required=False, allow_blank=True, max_length=10000)
    rules_text = serializers.CharField(required=False, allow_blank=True, max_length=30000)
    timezone = serializers.CharField(max_length=64, required=False, default="Africa/Dar_es_Salaam")
    registration_opens_at = serializers.DateTimeField(required=False, allow_null=True)
    registration_closes_at = serializers.DateTimeField(required=False, allow_null=True)
    starts_at = serializers.DateTimeField(required=False, allow_null=True)
    ends_at = serializers.DateTimeField(required=False, allow_null=True)
    scoreboard_freeze_enabled = serializers.BooleanField(required=False)
    leadership_contact_name = serializers.CharField(required=False, allow_blank=True, max_length=150)
    leadership_contact_email = serializers.EmailField(required=False, allow_blank=True, max_length=254)
    leadership_contact_phone = serializers.CharField(required=False, allow_blank=True, max_length=50)
    leadership_contact_note = serializers.CharField(required=False, allow_blank=True, max_length=5000)
    competitor_capacity = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    guest_capacity = serializers.IntegerField(min_value=0, required=False, allow_null=True)
    responsible_administrator = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(is_active=True, account_status=User.AccountStatus.ACTIVE),
        required=False,
        allow_null=True,
    )
    force = serializers.BooleanField(required=False, default=False)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)

    def validate_name(self, value):
        cleaned = " ".join((value or "").split())
        if not cleaned:
            raise serializers.ValidationError("Enter an event name.")
        return cleaned

    def validate_timezone(self, value):
        try:
            ZoneInfo(value)
        except ZoneInfoNotFoundError:
            raise serializers.ValidationError("Enter a valid IANA timezone.")
        return value


class EventTransitionSerializer(RejectUnknownFieldsMixin, serializers.Serializer):
    to_state = serializers.ChoiceField(choices=Event.State.choices)
    reason = serializers.CharField(required=False, allow_blank=True, max_length=500)


class EventPatchSerializer(EventWriteSerializer):
    name = serializers.CharField(max_length=150, required=False)
