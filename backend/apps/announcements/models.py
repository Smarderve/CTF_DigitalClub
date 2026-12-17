from django.conf import settings
from django.db import models
from django.utils import timezone


class Announcement(models.Model):
    class Audience(models.TextChoices):
        PUBLIC = "PUBLIC", "Public"
        COMPETITORS = "COMPETITORS", "Competitors"
        GUESTS = "GUESTS", "Guests"
        ADMINISTRATORS = "ADMINISTRATORS", "Administrators"

    class Status(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"

    event = models.ForeignKey("events.Event", on_delete=models.CASCADE, related_name="announcements")
    title = models.CharField(max_length=180)
    body = models.TextField()
    audience = models.CharField(max_length=16, choices=Audience.choices, default=Audience.PUBLIC)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="announcements"
    )
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-published_at", "-id"]
        indexes = [models.Index(fields=["event", "status", "audience"])]


class AnnouncementRevision(models.Model):
    announcement = models.ForeignKey(Announcement, on_delete=models.CASCADE, related_name="revisions")
    title = models.CharField(max_length=180)
    body = models.TextField()
    audience = models.CharField(max_length=16, choices=Announcement.Audience.choices)
    editor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="announcement_revisions"
    )
    edited_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ["-edited_at", "-id"]
