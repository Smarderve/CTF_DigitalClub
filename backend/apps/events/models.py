from django.conf import settings
from django.db import models
from django.utils import timezone


class Event(models.Model):
    class State(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        REGISTRATION_OPEN = "REGISTRATION_OPEN", "Registration open"
        REGISTRATION_CLOSED = "REGISTRATION_CLOSED", "Registration closed"
        ACTIVE = "ACTIVE", "Active"
        FROZEN = "FROZEN", "Frozen (event lifecycle)"
        COMPLETED = "COMPLETED", "Completed"
        ARCHIVED = "ARCHIVED", "Archived"

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=80, unique=True)
    description = models.TextField(blank=True, default="")
    rules_text = models.TextField(blank=True, default="")
    state = models.CharField(max_length=24, choices=State.choices, default=State.DRAFT)
    timezone = models.CharField(max_length=64, default="Africa/Dar_es_Salaam")

    registration_opens_at = models.DateTimeField(null=True, blank=True)
    registration_closes_at = models.DateTimeField(null=True, blank=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)

    # D-14 scoreboard freeze is an independent configuration switch. It is NOT
    # the event lifecycle FROZEN state.
    scoreboard_freeze_enabled = models.BooleanField(default=False)
    first_blood_bonus_points = models.PositiveIntegerField(default=0)
    results_published_at = models.DateTimeField(null=True, blank=True)

    # Contact information shown when a college has no remaining positions.
    leadership_contact_name = models.CharField(max_length=150, blank=True, default="")
    leadership_contact_email = models.EmailField(max_length=254, blank=True, default="")
    leadership_contact_phone = models.CharField(max_length=50, blank=True, default="")
    leadership_contact_note = models.TextField(blank=True, default="")

    # Optional event-wide capacity. NULL means unlimited.
    competitor_capacity = models.PositiveIntegerField(null=True, blank=True)
    guest_capacity = models.PositiveIntegerField(null=True, blank=True)
    competitor_reserved = models.PositiveIntegerField(default=0)
    guest_reserved = models.PositiveIntegerField(default=0)

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_events",
    )
    responsible_administrator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="responsible_events",
    )

    published_at = models.DateTimeField(null=True, blank=True)
    registration_closed_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    archived_at = models.DateTimeField(null=True, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(competitor_reserved__gte=0) & models.Q(guest_reserved__gte=0),
                name="event_reserved_non_negative",
            ),
        ]

    def __str__(self):
        return self.name

    def registration_window_open(self, now=None) -> bool:
        now = now or timezone.now()
        if self.state != self.State.REGISTRATION_OPEN:
            return False
        if self.registration_opens_at is None:
            return False
        if self.registration_closes_at is not None and now >= self.registration_closes_at:
            return False
        return self.registration_opens_at <= now

    def registration_window_reason(self, now=None) -> str:
        now = now or timezone.now()
        if self.state == self.State.DRAFT:
            return "Event is still a draft."
        if self.state == self.State.PUBLISHED:
            return "Registration has not opened yet."
        if self.state == self.State.REGISTRATION_CLOSED:
            return "Registration is closed."
        if self.state in (self.State.ACTIVE, self.State.FROZEN, self.State.COMPLETED, self.State.ARCHIVED):
            return "The event is no longer accepting registrations."
        if self.registration_opens_at is None:
            return "Registration opening date is not configured."
        if now < self.registration_opens_at:
            return "Registration has not opened yet."
        if self.registration_closes_at is not None and now >= self.registration_closes_at:
            return "Registration has closed."
        return ""

    def has_started(self, now=None) -> bool:
        now = now or timezone.now()
        if self.state in (self.State.ACTIVE, self.State.FROZEN, self.State.COMPLETED, self.State.ARCHIVED):
            return True
        return bool(self.starts_at and now >= self.starts_at)
