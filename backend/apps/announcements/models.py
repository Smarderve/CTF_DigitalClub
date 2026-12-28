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

    class Category(models.TextChoices):
        CHALLENGES = "CHALLENGES", "Challenges"
        COMPETITION = "COMPETITION", "Competition"
        ANNOUNCEMENT = "ANNOUNCEMENT", "Announcement"
        LEADERBOARD = "LEADERBOARD", "Leaderboard"
        CERTIFICATES = "CERTIFICATES", "Certificates"
        ACCOUNT = "ACCOUNT", "Account"
        SECURITY = "SECURITY", "Security"

    class TargetType(models.TextChoices):
        ALL = "ALL", "All registered participants"
        UNIVERSITY = "UNIVERSITY", "Participants from a university"
        COMPETITORS = "COMPETITORS", "Challenger accounts"
        GUESTS = "GUESTS", "Guest accounts"
        INDIVIDUALS = "INDIVIDUALS", "Individual participants"
        ADMINISTRATORS = "ADMINISTRATORS", "Administrators"

    class Priority(models.TextChoices):
        LOW = "LOW", "Low"
        NORMAL = "NORMAL", "Normal"
        HIGH = "HIGH", "High"
        URGENT = "URGENT", "Urgent"

    class Source(models.TextChoices):
        ADMIN = "ADMIN", "Administrator"
        SYSTEM = "SYSTEM", "Automatic platform event"

    event = models.ForeignKey("events.Event", on_delete=models.CASCADE, related_name="announcements")
    title = models.CharField(max_length=180)
    body = models.TextField()
    category = models.CharField(max_length=20, choices=Category.choices, default=Category.ANNOUNCEMENT)
    audience = models.CharField(max_length=16, choices=Audience.choices, default=Audience.PUBLIC)
    target_type = models.CharField(max_length=16, choices=TargetType.choices, default=TargetType.ALL)
    target_university = models.ForeignKey(
        "universities.University", null=True, blank=True, on_delete=models.SET_NULL, related_name="targeted_announcements"
    )
    target_users = models.ManyToManyField(
        settings.AUTH_USER_MODEL, blank=True, related_name="targeted_announcements"
    )
    action_url = models.CharField(max_length=300, blank=True, default="")
    source = models.CharField(max_length=10, choices=Source.choices, default=Source.ADMIN, db_index=True)
    dedupe_key = models.CharField(max_length=200, null=True, blank=True, unique=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    priority = models.CharField(max_length=10, choices=Priority.choices, default=Priority.NORMAL)
    scheduled_for = models.DateTimeField(null=True, blank=True, db_index=True)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="announcements"
    )
    published_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-published_at", "-id"]
        indexes = [
            models.Index(fields=["event", "status", "audience"]),
            models.Index(fields=["event", "status", "source"]),
            models.Index(fields=["status", "published_at"]),
        ]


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
