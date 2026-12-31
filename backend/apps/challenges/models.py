import os
import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone


def attachment_upload_to(instance, filename):
    ext = os.path.splitext(filename or "")[1].lower()
    if len(ext) > 12 or not ext.replace(".", "").isalnum():
        ext = ".bin"
    return f"private/challenge_attachments/{instance.challenge_id}/{uuid.uuid4().hex}{ext}"


class ChallengeCategory(models.Model):
    """Event-owned challenge category with a stable slug and display name."""

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="challenge_categories")
    name = models.CharField(max_length=60)
    slug = models.SlugField(max_length=60)
    description = models.TextField(blank=True, default="")
    order = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["event", "slug"], name="uniq_challenge_category_slug_per_event"),
            models.UniqueConstraint(fields=["event", "name"], name="uniq_challenge_category_name_per_event"),
        ]

    def __str__(self):
        return self.name


class Challenge(models.Model):
    class State(models.TextChoices):
        DRAFT = "DRAFT", "Draft"
        PUBLISHED = "PUBLISHED", "Published"
        DISABLED = "DISABLED", "Disabled"
        BLOCKED = "BLOCKED", "Blocked"

    class Difficulty(models.TextChoices):
        EASY = "EASY", "Easy"
        MEDIUM = "MEDIUM", "Medium"
        HARD = "HARD", "Hard"
        INSANE = "INSANE", "Insane"
        EXPERT = "EXPERT", "Expert"

    class PointsMode(models.TextChoices):
        FIXED = "FIXED", "Fixed"
        DYNAMIC = "DYNAMIC", "Dynamic"

    event = models.ForeignKey("events.Event", on_delete=models.PROTECT, related_name="challenges")
    title = models.CharField(max_length=160)
    slug = models.SlugField(max_length=100)
    description = models.TextField(blank=True, default="")
    public_writeup = models.TextField(blank=True, default="")
    solution_guide = models.TextField(blank=True, default="")
    category = models.ForeignKey(ChallengeCategory, on_delete=models.PROTECT, related_name="challenges")
    difficulty = models.CharField(max_length=12, choices=Difficulty.choices, default=Difficulty.EASY)
    points_mode = models.CharField(max_length=12, choices=PointsMode.choices, default=PointsMode.FIXED)
    fixed_points = models.PositiveIntegerField(default=100)
    first_blood_bonus_points = models.PositiveIntegerField(null=True, blank=True)
    initial_points = models.PositiveIntegerField(default=500)
    minimum_points = models.PositiveIntegerField(default=100)
    decay_span = models.PositiveIntegerField(default=50)
    state = models.CharField(max_length=12, choices=State.choices, default=State.DRAFT)
    blocked_at = models.DateTimeField(null=True, blank=True)
    blocked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="blocked_challenges"
    )
    block_reason = models.CharField(max_length=255, blank=True, default="")
    blocked_from_state = models.CharField(max_length=12, choices=State.choices, blank=True, default="")
    replaces = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.SET_NULL, related_name="replacements"
    )
    replacement_note = models.TextField(blank=True, default="")
    release_at = models.DateTimeField(null=True, blank=True)
    lock_at = models.DateTimeField(null=True, blank=True)
    locked_at = models.DateTimeField(null=True, blank=True)
    order = models.PositiveIntegerField(default=0)
    hint_limit = models.PositiveSmallIntegerField(null=True, blank=True)
    case_sensitive_flag = models.BooleanField(default=False)
    trim_whitespace_flag = models.BooleanField(default=True)
    flag_hash = models.CharField(max_length=128, blank=True, default="")
    solve_count = models.PositiveIntegerField(default=0)
    first_blood_at = models.DateTimeField(null=True, blank=True)
    first_blood_user = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="first_bloods"
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="created_challenges"
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="updated_challenges"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["event", "slug"], name="uniq_challenge_slug_per_event"),
            models.CheckConstraint(condition=Q(initial_points__gt=0), name="challenge_initial_points_positive"),
            models.CheckConstraint(condition=Q(decay_span__gte=1), name="challenge_decay_span_positive"),
            models.CheckConstraint(
                condition=Q(minimum_points__lte=models.F("initial_points")),
                name="challenge_minimum_not_above_initial",
            ),
        ]
        indexes = [models.Index(fields=["event", "state", "release_at"])]

    def __str__(self):
        return self.title

    @property
    def is_released(self):
        now = timezone.now()
        if self.state != self.State.PUBLISHED or self.locked_at is not None:
            return False
        if self.lock_at is not None and self.lock_at <= now:
            return False
        return self.release_at is None or self.release_at <= now


class ChallengeAttachment(models.Model):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="attachments")
    file = models.FileField(upload_to=attachment_upload_to, blank=True, default="")
    original_name = models.CharField(max_length=255)
    content_type = models.CharField(max_length=100, blank=True, default="")
    size = models.PositiveIntegerField(default=0)
    sha256 = models.CharField(max_length=64, blank=True, default="")
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="uploaded_attachments"
    )
    uploaded_at = models.DateTimeField(auto_now_add=True)
    removed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["id"]

    @property
    def active(self):
        return self.removed_at is None and bool(self.file)


class Hint(models.Model):
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="hints")
    order = models.PositiveSmallIntegerField(default=1)
    title = models.CharField(max_length=160)
    body = models.TextField()
    released = models.BooleanField(default=False)
    released_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="created_hints"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["order", "id"]
        constraints = [models.UniqueConstraint(fields=["challenge", "order"], name="uniq_hint_order_per_challenge")]


class HintAccess(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="hint_accesses")
    hint = models.ForeignKey(Hint, on_delete=models.CASCADE, related_name="accesses")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "hint"], name="uniq_hint_access_user_hint")]


class ChallengeTimer(models.Model):
    """Server-authoritative per-participant, per-challenge solving timer."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="challenge_timers")
    challenge = models.ForeignKey(Challenge, on_delete=models.CASCADE, related_name="timers")
    accumulated_ms = models.BigIntegerField(default=0)
    running = models.BooleanField(default=False)
    running_since = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["challenge", "user"], name="uniq_challenge_timer_user"),
            models.CheckConstraint(
                condition=models.Q(
                    models.Q(running=True, running_since__isnull=False)
                    | models.Q(running=False)
                ),
                name="challengetimer_running_state_consistency",
            ),
            models.CheckConstraint(
                condition=~models.Q(running=True, started_at__isnull=True),
                name="challengetimer_running_requires_started_at",
            ),
        ]
        indexes = [models.Index(fields=["user", "challenge"])]

    def elapsed_ms(self, now=None) -> int:
        now = now or timezone.now()
        total = int(self.accumulated_ms or 0)
        if self.running and self.running_since is not None:
            delta = int((now - self.running_since).total_seconds() * 1000)
            total += max(0, delta)
        return max(0, total)
