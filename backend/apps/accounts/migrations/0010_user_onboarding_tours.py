from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0009_alter_permissiongrant_permission_code_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="onboarding_tours",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
