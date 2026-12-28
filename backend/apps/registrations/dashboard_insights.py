"""Derived participant progression, recommendations and personal activity.

These values are display-only. Competition points stay in ``ScoreLedger`` and
leaderboard order stays in ``apps.scoring.services.leaderboard``. Progression XP
is derived deterministically from authoritative ``Solve`` records.
"""

from collections import Counter, defaultdict

from django.utils import timezone

DIFFICULTY_XP = {
    "EASY": 12,
    "MEDIUM": 22,
    "HARD": 36,
    "INSANE": 55,
    "EXPERT": 80,
}
DIFFICULTY_ORDER = ["EASY", "MEDIUM", "HARD", "INSANE", "EXPERT"]

RANKS = [
    ("initiate", "Initiate", 1, 2, "First steps into the arena."),
    ("analyst", "Analyst", 3, 4, "Reading systems and finding the first cracks."),
    ("operator", "Operator", 5, 6, "Turning findings into repeatable results."),
    ("specialist", "Specialist", 7, 9, "Focused skill across multiple disciplines."),
    ("expert", "Expert", 10, 12, "Solving hard problems under pressure."),
    ("elite", "Elite", 13, 15, "Consistent high-level performance."),
    ("master", "Master", 16, 19, "Deep command of offensive and defensive craft."),
    ("grandmaster", "Grandmaster", 20, None, "A benchmark competitor in the Digital Club."),
]
RANK_BY_KEY = {
    key: {
        "key": key,
        "label": label,
        "min_level": minimum,
        "max_level": maximum,
        "description": description,
    }
    for key, label, minimum, maximum, description in RANKS
}


def xp_to_reach_level(level: int) -> int:
    """Cumulative XP needed to start a level. Level 1 starts at 0 XP."""
    if level <= 1:
        return 0
    n = level - 1
    return n * (5 * level + 40)


def level_requirement(level: int) -> int:
    return 50 + (level - 1) * 10


def level_for_xp(xp: int) -> int:
    level = 1
    while xp >= xp_to_reach_level(level + 1):
        level += 1
    return level


def rank_for_level(level: int) -> dict:
    for key, label, minimum, maximum, description in RANKS:
        if level >= minimum and (maximum is None or level <= maximum):
            return RANK_BY_KEY[key]
    return RANK_BY_KEY["grandmaster"]


def next_rank_for(level: int) -> dict | None:
    for key, label, minimum, _maximum, description in RANKS:
        if minimum > level:
            return {
                "key": key,
                "label": label,
                "min_level": minimum,
                "description": description,
                "xp_required": xp_to_reach_level(minimum),
            }
    return None


def progression_payload(solves) -> dict:
    xp = 0
    for solve in solves:
        difficulty = getattr(getattr(solve, "challenge", None), "difficulty", "EASY")
        xp += DIFFICULTY_XP.get(difficulty, DIFFICULTY_XP["EASY"])
    level = level_for_xp(xp)
    rank = rank_for_level(level)
    level_start = xp_to_reach_level(level)
    level_end = xp_to_reach_level(level + 1)
    span = max(1, level_end - level_start)
    level_xp = max(0, xp - level_start)
    progress_pct = min(100, int(round((level_xp / span) * 100)))
    nxt = next_rank_for(level)
    if nxt is not None:
        nxt["xp_remaining"] = max(0, nxt["xp_required"] - xp)
    return {
        "xp": xp,
        "level": level,
        "rank": rank,
        "level_xp": level_xp,
        "level_xp_required": level_requirement(level),
        "level_start_xp": level_start,
        "level_end_xp": level_end,
        "level_progress_pct": progress_pct,
        "next_rank": nxt,
        "formula": "XP = sum of difficulty weights: Easy 12, Medium 22, Hard 36, Insane 55, Expert 80.",
    }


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
        category_new = challenge.category not in solved_categories
        if category_new:
            score += 5
        elif challenge.category in attempted_categories:
            score += 3
        if challenge.pk in attempted_ids:
            score += 4
        if challenge.solve_count == 0:
            score += 2
        elif challenge.solve_count <= 3:
            score += 1
        if category_new and challenge.category in attempted_categories:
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
        if challenge.category in {item[0].category for item in selected}:
            continue
        selected.append((challenge, reason))
        chosen.add(challenge.pk)
        if len(selected) >= limit:
            break
    # Second pass: fill remaining slots, at most two per category.
    if len(selected) < limit:
        category_counts: Counter = Counter(challenge.category for challenge, _reason in selected)
        for _score, _published, _pk, challenge, reason in scored:
            if challenge.pk in chosen or category_counts[challenge.category] >= 2:
                continue
            selected.append((challenge, reason))
            chosen.add(challenge.pk)
            category_counts[challenge.category] += 1
            if len(selected) >= limit:
                break
    return selected


def insights_payload(*, released, solves, recent_points) -> dict:
    released_by_category = Counter(challenge.category for challenge in released)
    released_by_difficulty = Counter(challenge.difficulty for challenge in released)
    solved_by_category = Counter(solve.challenge.category for solve in solves)
    solved_by_difficulty = Counter(solve.challenge.difficulty for solve in solves)
    categories = []
    for name, total in sorted(released_by_category.items(), key=lambda item: (-item[1], item[0])):
        solved = min(total, solved_by_category.get(name, 0))
        categories.append(
            {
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
                "category": solve.challenge.category,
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


def activity_payload(*, solves, submissions, limit: int = 12) -> list[dict]:
    """Build a private chronological feed from actual solves and attempts."""
    events: list[dict] = []
    ordered_solves = sorted(solves, key=lambda item: (item.solved_at, item.pk))
    running_xp = 0
    previous_rank_key = None
    previous_level = 1
    for index, solve in enumerate(ordered_solves, start=1):
        challenge = solve.challenge
        if index == 1:
            events.append(
                {
                    "id": f"achievement-first-solve-{solve.pk}",
                    "type": "ACHIEVEMENT",
                    "title": "First flag captured",
                    "description": f"Opened your account with {challenge.title}.",
                    "challenge": {"id": challenge.pk, "title": challenge.title, "category": challenge.category, "difficulty": challenge.difficulty},
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        if index in (5, 10, 25):
            events.append(
                {
                    "id": f"achievement-milestone-{index}-{solve.pk}",
                    "type": "ACHIEVEMENT",
                    "title": f"{index} challenges solved",
                    "description": "Progression milestone reached.",
                    "challenge": None,
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        running_xp += DIFFICULTY_XP.get(challenge.difficulty, DIFFICULTY_XP["EASY"])
        level = level_for_xp(running_xp)
        rank = rank_for_level(level)
        if previous_rank_key is not None and rank["key"] != previous_rank_key:
            events.append(
                {
                    "id": f"rank-{rank['key']}-{solve.pk}",
                    "type": "RANK",
                    "title": f"Rank up: {rank['label']}",
                    "description": f"Reached level {level} and entered the {rank['label']} tier.",
                    "challenge": None,
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        elif level > previous_level and index > 1:
            events.append(
                {
                    "id": f"level-{level}-{solve.pk}",
                    "type": "LEVEL",
                    "title": f"Reached level {level}",
                    "description": f"{rank['label']} progress updated.",
                    "challenge": None,
                    "points": 0,
                    "created_at": solve.solved_at.isoformat(),
                }
            )
        previous_rank_key = rank["key"]
        previous_level = level
        events.append(
            {
                "id": f"solve-{solve.pk}",
                "type": "FIRST_BLOOD" if solve.is_first_blood else "SOLVE",
                "title": "First Blood claimed" if solve.is_first_blood else "Challenge solved",
                "description": f"{'First solver on' if solve.is_first_blood else 'Solved'} {challenge.title}",
                "challenge": {"id": challenge.pk, "title": challenge.title, "category": challenge.category, "difficulty": challenge.difficulty},
                "points": solve.awarded_points,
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
                "challenge": {"id": challenge.pk, "title": challenge.title, "category": challenge.category, "difficulty": challenge.difficulty},
                "points": 0,
                "created_at": submission.created_at.isoformat(),
            }
        )
    events.sort(key=lambda item: (item["created_at"], item["id"]), reverse=True)
    return events[:limit]
