import re

from django.db import migrations, models
import django.db.models.functions.text


def populate_usernames(apps, schema_editor):
    User = apps.get_model("accounts", "User")
    seen = set()
    for user in User.objects.order_by("id"):
        base = re.sub(r"[^a-z0-9_]", "", (user.email or "").split("@", 1)[0].lower())
        if len(base) < 3:
            base = f"user{user.pk}"
        base = base[:24]
        candidate = base
        counter = 1
        while candidate in seen or User.objects.filter(username=candidate).exclude(pk=user.pk).exists():
            counter += 1
            candidate = f"{base}_{counter}"[:30]
        seen.add(candidate)
        user.username = candidate
        user.save(update_fields=["username"])


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="username",
            field=models.CharField(max_length=30, null=True, blank=True),
        ),
        migrations.AddField(
            model_name="user",
            name="public_listing_opt_out",
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name="user",
            name="onboarding_challenger_completed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="user",
            name="onboarding_guest_completed_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RunPython(populate_usernames, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="user",
            name="username",
            field=models.CharField(max_length=30, unique=True),
        ),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.UniqueConstraint(
                django.db.models.functions.text.Lower("username"),
                name="uniq_username_case_insensitive",
            ),
        ),
    ]
