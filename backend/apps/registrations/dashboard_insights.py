"""Derived participant recommendations and personal activity.

These values are display-only. Competition points stay in ``ScoreLedger`` and
leaderboard order stays in ``apps.scoring.services.leaderboard``. Progression XP
comes only from the independent ``apps.progression`` ledger.
"""

from collections import Counter

from apps.challenges.categories import CATEGORY_DEFINITIONS

DIFFICULTY_ORDER = ["EASY", "MEDIUM", "HARD", "INSANE", "EXPERT"]


def _target_difficulty_index(level: int) -> int:
    if level <= 3:
        return 0
    if level <= 6:
        return 1
    if level <= 9:
        return 2
    if level <= 13:
        return 3
    return 4


def recommend_challenges(*, released, solved_ids: set[int], attempted_ids: set[int], solved_categories: set[str], attempted_categories: set[str], level: int, limit: int = 5) -> list[dict]:
    """Rank available unsolved challenges with a transparent rule-based score."""
    target = _target_difficulty_index(level)
    scored = []
    for challenge in released:
        if challenge.pk in solved_ids:
            continue
        diff_index = DIFFICULTY_ORDER.index(challenge.difficulty) if challenge.difficulty in DIFFICULTY_ORDER else 0
        distance = abs(diff_index - target)
        score = 12 - distance * 5
        if diff_index == target:
            score += 4
        elif diff_index == target + 1:
            score += 2
        elif diff_index < target:
            score += 1
        category_new = challenge.category.name not in solved_categories
        if category_new:
            score += 5
        elif challenge.category.name in attempted_categories:
            score += 3
        if challenge.pk in attempted_ids:
            score += 4
        if challenge.solve_count == 0:
            score += 2
        elif challenge.solve_count <= 3:
            score += 1
        if category_new and challenge.category.name in attempted_categories:
            reason = "Return to an attempted category"
        elif challenge.pk in attempted_ids:
            reason = "Continue an open attempt"
        elif category_new:
            reason = "Explore a new category"
        elif diff_index == target:
            reason = "Matches your current level"
        elif diff_index > target:
            reason = "Stretch challenge"
        else:
            reason = "Build consistency"
        scored.append((score, -(challenge.created_at.timestamp() if challenge.created_at else 0), challenge.pk, challenge, reason))
    scored.sort(key=lambda item: (-item[0], -item[1], item[2]))
    selected = []
    chosen: set[int] = set()
    # First pass: spread recommendations across different categories.
    for _score, _published, _pk, challenge, reason in scored:
        if challenge.category.name in {item[0].category for item in selected}:
            continue
        selected.append((challenge, reason))
        chosen.add(challenge.pk)
        if len(selected) >= limit:
            break
    # Second pass: fill remaining slots, at most two per category.
    if len(selected) < limit:
        category_counts: Counter = Counter(challenge.category.name for challenge, _reason in selected)
        for _score, _published, _pk, challenge, reason in scored:
            if challenge.pk in chosen or category_counts[challenge.category.name] >= 2:
                continue
            selected.append((challenge, reason))
            chosen.add(challenge.pk)
            category_counts[challenge.category.name] += 1
            if len(selected) >= limit:
                break
    return selected


def insights_payload(*, released, solves, recent_points) -> dict:
    released_by_category = Counter(challenge.category.name for challenge in released)
    released_by_difficulty = Counter(challenge.difficulty for challenge in released)
    solved_by_category = Counter(solve.challenge.category.name for solve in solves)
    solved_by_difficulty = Counter(solve.challenge.difficulty for solve in solves)
    categories = []
    for item in CATEGORY_DEFINITIONS:
        name = item["name"]
        total = released_by_category.get(name, 0)
        solved = min(total, solved_by_category.get(name, 0))
        categories.append(
            {
                "slug": item["slug"],
                "category": name,
                "total": total,
                "solved": solved,
                "percent": int(round((solved / total) * 100)) if total else 0,
            }
        )
    difficulties = []
    for difficulty in DIFFICULTY_ORDER:
        total = released_by_difficulty.get(difficulty, 0)
        solved = min(total, solved_by_difficulty.get(difficulty, 0))
        difficulties.append(
            {
                "difficulty": difficulty,
                "total": total,
                "solved": solved,
                "percent": int(round((solved / total) * 100)) if total else 0,
            }
        )
    first_blood_history = [
        {
            "id": solve.pk,
            "challenge": {
                "id": solve.challenge_id,
                "title": solve.challenge.title,
                "category": solve.challenge.category.name,
                "difficulty": solve.challenge.difficulty,
            },
            "points": solve.awarded_points,
            "solved_at": solve.solved_at.isoformat(),
        }
        for solve in solves
        if solve.is_first_blood
    ][:5]
    return {
        "categories": categories,
        "difficulties": difficulties,
        "first_blood_history": first_blood_history,
        "recent_points": recent_points,
    }


def activity_payload(*, solves, submissions, awards=None, limit: int = 12) -> list[dict]:
    """Build a private chronological feed from actual solves and attempts."""
    from apps.progression import services as progression_services

    events: list[dict] = []
    ordered_solves = sorted(solves, key=lambda item: (item.solved_at, item.pk))
    xp_by_solve = {award.solve_id: award.xp_awarded for award in (awards or []) if award.solve_id}
    milestones = progression_services.solve_achievements()
    running_xp = 0
    previous_tier_key = None
    previous_level = 1
    for index, solve in enumerate(ordered_solves, start=1):
        challenge = solve.challenge
        label = milestones.get(index)
        if label:
            events.append(
                {
                    "id": f"achievement-milestone-{index}-{solve.pk}",
                    "type": "ACHIEVEMENT",
                    "title": label,
                    "description": f"Solved {index} challenge{'' if index == 1 else 's'}.",
                    "challenge": None,
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        before = progression_services.progression_from_xp(running_xp)
        running_xp += xp_by_solve.get(solve.pk, 0)
        after = progression_services.progression_from_xp(running_xp)
        if previous_tier_key is not None and after["tier"]["key"] != previous_tier_key:
            events.append(
                {
                    "id": f"rank-{after['tier']['key']}-{solve.pk}",
                    "type": "RANK",
                    "title": f"Tier up: {after['tier']['label']}",
                    "description": f"Entered the {after['tier']['label']} tier at {running_xp:,} total XP.",
                    "challenge": None,
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        elif after["level"] > before["level"] and index > 1:
            events.append(
                {
                    "id": f"level-{after['level']}-{solve.pk}",
                    "type": "LEVEL",
                    "title": f"Reached level {after['level']}",
                    "description": f"{after['tier']['label']} progress updated.",
                    "challenge": None,
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        previous_tier_key = after["tier"]["key"]
        previous_level = after["level"]
        events.append(
            {
                "id": f"solve-{solve.pk}",
                "type": "FIRST_BLOOD" if solve.is_first_blood else "SOLVE",
                "title": "First Blood claimed" if solve.is_first_blood else "Challenge solved",
                "description": f"{'First solver on' if solve.is_first_blood else 'Solved'} {challenge.title}",
                "challenge": {"id": challenge.pk, "title": challenge.title, "category": challenge.category.name, "difficulty": challenge.difficulty},
                "points": solve.awarded_points,
                "progression_xp": xp_by_solve.get(solve.pk, 0),
                "first_blood": bool(solve.is_first_blood),
                "created_at": solve.solved_at.isoformat(),
            }
        )
    for submission in submissions:
        if submission.result not in ("INCORRECT", "NOT_ACCEPTED"):
            continue
        challenge = submission.challenge
        events.append(
            {
                "id": f"attempt-{submission.pk}",
                "type": "ATTEMPT",
                "title": "Flag attempt",
                "description": f"Submitted an incorrect flag for {challenge.title}.",
                "challenge": {"id": challenge.pk, "title": challenge.title, "category": challenge.category.name, "difficulty": challenge.difficulty},
                "points": 0,
                "created_at": submission.created_at.isoformat(),
            }
        )
    events.sort(key=lambda item: (item["created_at"], item["id"]), reverse=True)
    return events[:limit]
