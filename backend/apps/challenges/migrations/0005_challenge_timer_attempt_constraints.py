# Generated manually as part of Phase 1: server-controlled challenge attempts.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('challenges', '0004_challenge_lock_at_challenge_locked_at'),
    ]

    operations = [
        migrations.AddConstraint(
            model_name='challengetimer',
            constraint=models.CheckConstraint(
                condition=(
                    models.Q(running=True, running_since__isnull=False)
                    | models.Q(running=False)
                ),
                name='challengetimer_running_state_consistency',
            ),
        ),
        migrations.AddConstraint(
            model_name='challengetimer',
            constraint=models.CheckConstraint(
                condition=~models.Q(running=True, started_at__isnull=True),
                name='challengetimer_running_requires_started_at',
            ),
        ),
    ]
