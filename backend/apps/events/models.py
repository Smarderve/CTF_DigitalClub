from django.db import models


class Event(models.Model):
    """Minimal event record for the milestone.

    Full event lifecycle, configuration and transitions belong to a later phase.
    """

    class State(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        SCHEDULED = "SCHEDULED", "Scheduled"
        REGISTRATION_OPEN = "REGISTRATION_OPEN", "Registration open"
        REGISTRATION_CLOSED = "REGISTRATION_CLOSED", "Registration closed"
        ACTIVE = "ACTIVE", "Active"
        FROZEN = "FROZEN", "Frozen"
        CLOSED = "CLOSED", "Closed"
        RESULTS_PUBLISHED = "RESULTS_PUBLISHED", "Results published"
        ARCHIVED = "ARCHIVED", "Archived"

    name = models.CharField(max_length=150)
    slug = models.SlugField(max_length=80, unique=True)
    state = models.CharField(max_length=24, choices=State.choices, default=State.DRAFT)
    timezone = models.CharField(max_length=64, default="Africa/Dar_es_Salaam")
    registration_opens_at = models.DateTimeField(null=True, blank=True)
    registration_closes_at = models.DateTimeField(null=True, blank=True)
    starts_at = models.DateTimeField(null=True, blank=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    scoreboard_freeze_enabled = models.BooleanField(default=False)
    rules_text = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["id"]

    def __str__(self):
        return self.name
