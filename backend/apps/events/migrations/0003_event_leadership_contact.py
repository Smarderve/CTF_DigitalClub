from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0002_event_archived_at_event_competitor_capacity_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="event",
            name="leadership_contact_name",
            field=models.CharField(blank=True, default="", max_length=150),
        ),
        migrations.AddField(
            model_name="event",
            name="leadership_contact_email",
            field=models.EmailField(blank=True, default="", max_length=254),
        ),
        migrations.AddField(
            model_name="event",
            name="leadership_contact_phone",
            field=models.CharField(blank=True, default="", max_length=50),
        ),
        migrations.AddField(
            model_name="event",
            name="leadership_contact_note",
            field=models.TextField(blank=True, default=""),
        ),
    ]
