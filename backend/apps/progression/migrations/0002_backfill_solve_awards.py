from django.db import migrations


DEFAULT_XP = {
    "EASY": 100,
    "MEDIUM": 175,
    "HARD": 275,
    "INSANE": 350,
    "EXPERT": 400,
}


def backfill_solve_awards(apps, schema_editor):
    Solve = apps.get_model("submissions", "Solve")
    ProgressAward = apps.get_model("progression", "ProgressAward")
    Challenge = apps.get_model("challenges", "Challenge")
    difficulties = dict(Challenge.objects.values_list("pk", "difficulty"))
    existing_solve_ids = set(
        ProgressAward.objects.filter(solve_id__isnull=False).values_list("solve_id", flat=True)
    )
    for solve in Solve.objects.order_by("solved_at", "id").iterator():
        if solve.pk in existing_solve_ids:
            continue
        difficulty = difficulties.get(solve.challenge_id, "EASY")
        ProgressAward.objects.create(
            user_id=solve.user_id,
            event_id=solve.event_id,
            challenge_id=solve.challenge_id,
            solve_id=solve.pk,
            xp_awarded=DEFAULT_XP.get(difficulty, DEFAULT_XP["EASY"]),
            difficulty_at_solve=difficulty,
            reason="Challenge solved (backfilled from solve record)",
        )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):
    dependencies = [
        ("progression", "0001_initial"),
        ("submissions", "0002_solve_started_at_solve_time_spent_seconds"),
    ]

    operations = [
        migrations.RunPython(backfill_solve_awards, noop_reverse),
    ]
