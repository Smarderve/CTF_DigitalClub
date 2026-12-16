from django.db import models


class University(models.Model):
    class Type(models.TextChoices):
        KIUT = "KIUT", "KIUT"
        OTHER = "OTHER", "Other university"

    name = models.CharField(max_length=150)
    short_name = models.CharField(max_length=30, unique=True)
    type = models.CharField(max_length=8, choices=Type.choices, default=Type.OTHER)
    active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.short_name
