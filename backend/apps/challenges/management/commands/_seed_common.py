"""Shared builder for the original challenge seed pack."""

from apps.challenges.models import Challenge

E = Challenge.Difficulty.EASY
M = Challenge.Difficulty.MEDIUM
H = Challenge.Difficulty.HARD


def A(filename, content, content_type="text/plain"):
    if isinstance(content, str):
        content = content.encode("utf-8")
    return {"filename": filename, "content": content, "content_type": content_type}


def C(slug, title, category, difficulty, points, flag, summary, instructions, solution, *, materials="", attachments=None, hint=None):
    description = (
        "Description\n" + summary.strip() + "\n\n"
        "Instructions\n" + instructions.strip() + "\n\n"
        "Materials\n" + (materials.strip() if materials.strip() else "Use the description, instructions and any attachments on this page.")
    )
    return {
        "slug": slug,
        "title": title,
        "category": category,
        "difficulty": difficulty,
        "points": points,
        "flag": flag,
        "description": description,
        "solution_guide": solution.strip(),
        "attachments": attachments or [],
        "hint": hint,
    }
