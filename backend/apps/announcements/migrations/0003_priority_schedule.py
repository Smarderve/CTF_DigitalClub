from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("announcements", "0002_announcement_action_url_announcement_category_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="announcement",
            name="priority",
            field=models.CharField(
                choices=[("LOW", "Low"), ("NORMAL", "Normal"), ("HIGH", "High"), ("URGENT", "Urgent")],
                default="NORMAL",
                max_length=10,
            ),
        ),
        migrations.AddField(
            model_name="announcement",
            name="scheduled_for",
            field=models.DateTimeField(blank=True, db_index=True, null=True),
        ),
    ]
