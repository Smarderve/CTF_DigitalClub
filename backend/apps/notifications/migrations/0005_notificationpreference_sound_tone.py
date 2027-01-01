from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("notifications", "0004_notification_live_activity_kinds"),
    ]

    operations = [
        migrations.AddField(
            model_name="notificationpreference",
            name="sound_tone",
            field=models.CharField(
                choices=[
                    ("CHIME", "Classic chime"),
                    ("SOFT", "Soft pulse"),
                    ("BELL", "Clear bell"),
                ],
                default="CHIME",
                max_length=16,
            ),
        ),
    ]
