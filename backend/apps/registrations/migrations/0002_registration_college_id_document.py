from django.db import migrations, models
from django.db.models import Q


class Migration(migrations.Migration):
    dependencies = [
        ("registrations", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="registration",
            name="college_id_document",
            field=models.FileField(blank=True, default="", upload_to="private/college_ids/%Y/%m/"),
        ),
        migrations.AddField(
            model_name="registration",
            name="college_id_original_name",
            field=models.CharField(blank=True, default="", max_length=255),
        ),
        migrations.AddField(
            model_name="registration",
            name="college_id_content_type",
            field=models.CharField(blank=True, default="", max_length=100),
        ),
        migrations.AddField(
            model_name="registration",
            name="college_id_size",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="registration",
            name="college_id_sha256",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
        migrations.AddField(
            model_name="registration",
            name="college_id_uploaded_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.RemoveConstraint(
            model_name="registration",
            name="uniq_active_competitor_number_per_event_university",
        ),
        migrations.AddConstraint(
            model_name="registration",
            constraint=models.UniqueConstraint(
                condition=Q(status__in=["SUBMITTED", "SLOT_RESERVED", "UNDER_REVIEW", "APPROVED"])
                & ~Q(registration_number_normalized=""),
                fields=("event", "university", "registration_number_normalized"),
                name="uniq_active_competitor_number_per_event_university",
            ),
        ),
    ]
