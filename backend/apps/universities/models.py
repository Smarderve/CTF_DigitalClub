from django.db import models


class University(models.Model):
    class Type(models.TextChoices):
        KIUT = "KIUT", "KIUT"
        OTHER = "OTHER", "Other university"

    name = models.CharField(max_length=150)
    short_name = models.CharField(max_length=30, unique=True)
    type = models.CharField(max_length=8, choices=Type.choices, default=Type.OTHER)
    is_unlisted = models.BooleanField(default=False)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.short_name

    def save(self, *args, **kwargs):
        self.name = " ".join((self.name or "").split())
        self.short_name = "".join((self.short_name or "").split()).upper()
        super().save(*args, **kwargs)


DEFAULT_COMPETITOR_LIMIT = 5
DEFAULT_KIUT_GUEST_LIMIT = None  # NULL means unlimited.
DEFAULT_OTHER_GUEST_LIMIT = 10
DEFAULT_ALLOCATION_LIMITS = {
    University.Type.KIUT: (DEFAULT_COMPETITOR_LIMIT, DEFAULT_KIUT_GUEST_LIMIT),
    University.Type.OTHER: (DEFAULT_COMPETITOR_LIMIT, DEFAULT_OTHER_GUEST_LIMIT),
}


class UniversityAllocation(models.Model):
    """Per-event capacity for one university.

    Reserved counters are maintained transactionally with conditional updates.
    The upper bound is enforced by those conditional updates so an authorised
    administrator can explicitly lower a limit below existing reservations with
    a reason, without automatic eviction.
    """

    event = models.ForeignKey(
        "events.Event",
        on_delete=models.CASCADE,
        related_name="allocations",
    )
    university = models.ForeignKey(
        University,
        on_delete=models.PROTECT,
        related_name="allocations",
    )
    competitor_limit = models.PositiveIntegerField(null=True, blank=True)
    guest_limit = models.PositiveIntegerField(null=True, blank=True)
    competitor_reserved = models.PositiveIntegerField(default=0)
    guest_reserved = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["university__name"]
        constraints = [
            models.UniqueConstraint(fields=["event", "university"], name="uniq_allocation_event_university"),
            models.CheckConstraint(
                condition=models.Q(competitor_reserved__gte=0) & models.Q(guest_reserved__gte=0),
                name="allocation_reserved_non_negative",
            ),
        ]

    def __str__(self):
        return f"{self.event_id}:{self.university_id}"

    @property
    def competitor_available(self) -> int | None:
        if self.competitor_limit is None:
            return None
        return max(0, self.competitor_limit - self.competitor_reserved)

    @property
    def guest_available(self) -> int | None:
        if self.guest_limit is None:
            return None
        return max(0, self.guest_limit - self.guest_reserved)
