from django.db import migrations, models


def assign_existing_avatar_variants(apps, schema_editor):
    from apps.accounts import avatars

    User = apps.get_model("accounts", "User")
    avatars.backfill_avatar_variants(User)


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0007_user_is_staff_user_is_superuser_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="avatar_variant",
            field=models.CharField(blank=True, editable=False, max_length=96, null=True),
        ),
        migrations.RunPython(assign_existing_avatar_variants, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="user",
            constraint=models.UniqueConstraint(
                condition=models.Q(("avatar_variant__isnull", False)),
                fields=("avatar_variant",),
                name="uniq_avatar_variant",
            ),
        ),
    ]
