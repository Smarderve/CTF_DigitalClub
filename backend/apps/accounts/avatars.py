"""Catalog and allocation helpers for unique default profile avatars.

The catalog is intentionally data-driven. Add new backgrounds, gradients or
approved silhouette designs to the tables below; a migration is not needed to
extend the catalog, and allocation always checks the database before choosing.
"""

from functools import lru_cache
import secrets

SILHOUETTE_DESIGNS = ("classic",)

# Each solid background lists only silhouette colours chosen for strong contrast.
SOLID_BACKGROUNDS = (
    {"key": "kiut-green", "color": "#06AC6A", "silhouettes": ("#FFFFFF", "#062A1D", "#FFF4D6")},
    {"key": "deep-teal", "color": "#0B6E69", "silhouettes": ("#FFFFFF", "#E6FFFA", "#FFE08A")},
    {"key": "digital-blue", "color": "#0B5CAD", "silhouettes": ("#FFFFFF", "#E8F2FF", "#FFE08A")},
    {"key": "ocean-blue", "color": "#0E7490", "silhouettes": ("#FFFFFF", "#E0F2FE", "#FFE08A")},
    {"key": "navy", "color": "#12304F", "silhouettes": ("#FFFFFF", "#D9ECFF", "#FFE08A")},
    {"key": "indigo", "color": "#3B3FA0", "silhouettes": ("#FFFFFF", "#E0E7FF", "#FFE08A")},
    {"key": "violet", "color": "#5B3FA3", "silhouettes": ("#FFFFFF", "#F3E8FF", "#FFE08A")},
    {"key": "purple", "color": "#7B3FA0", "silhouettes": ("#FFFFFF", "#FCE7F3", "#FFE08A")},
    {"key": "magenta", "color": "#A51C6A", "silhouettes": ("#FFFFFF", "#FFE4F1", "#FFE08A")},
    {"key": "crimson", "color": "#B4232C", "silhouettes": ("#FFFFFF", "#FFE4E6", "#FFE08A")},
    {"key": "orange", "color": "#D96B18", "silhouettes": ("#101418", "#2B1400", "#3B1A00")},
    {"key": "amber", "color": "#C98A00", "silhouettes": ("#101418", "#291A00", "#3D2800")},
    {"key": "yellow", "color": "#E6B422", "silhouettes": ("#102A43", "#1F2937", "#3B2A00")},
    {"key": "lime", "color": "#7A9E1E", "silhouettes": ("#101418", "#1B2606", "#0B2B1B")},
    {"key": "mint", "color": "#8FD9C4", "silhouettes": ("#0B2B24", "#102A43", "#1F2937")},
    {"key": "light-blue", "color": "#9CCBF0", "silhouettes": ("#0B2545", "#102A43", "#1F2937")},
    {"key": "cream", "color": "#F1E3B5", "silhouettes": ("#2B2110", "#102A43", "#3B2A00")},
    {"key": "sand", "color": "#D9B382", "silhouettes": ("#2B2110", "#102A43", "#3B2A00")},
    {"key": "brown", "color": "#6B4226", "silhouettes": ("#FFFFFF", "#FFF4D6", "#FFE08A")},
    {"key": "forest", "color": "#14532D", "silhouettes": ("#FFFFFF", "#D8F5E3", "#FFE08A")},
    {"key": "charcoal", "color": "#2B3038", "silhouettes": ("#FFFFFF", "#E5E7EB", "#FFE08A")},
    {"key": "black", "color": "#101418", "silhouettes": ("#FFFFFF", "#F5F5F5", "#FFE08A")},
    {"key": "grey", "color": "#5B6570", "silhouettes": ("#FFFFFF", "#F8FAFC", "#FFF4D6")},
    {"key": "slate", "color": "#4A5568", "silhouettes": ("#FFFFFF", "#E2E8F0", "#FFE08A")},
    {"key": "rose", "color": "#BE185D", "silhouettes": ("#FFFFFF", "#FFE4E6", "#FFE08A")},
    {"key": "teal", "color": "#0F766E", "silhouettes": ("#FFFFFF", "#E6FFFA", "#FFE08A")},
)

GRADIENT_BACKGROUNDS = (
    {"key": "green-blue", "from": "#047A4A", "to": "#0B5CAD", "silhouettes": ("#FFFFFF", "#FFF4D6", "#E8F2FF")},
    {"key": "blue-purple", "from": "#0B5CAD", "to": "#5B3FA3", "silhouettes": ("#FFFFFF", "#E8F2FF", "#FFE08A")},
    {"key": "yellow-orange", "from": "#F2C230", "to": "#D96B18", "silhouettes": ("#101418", "#2B1400", "#3B1A00")},
    {"key": "pink-purple", "from": "#C22570", "to": "#6D28A8", "silhouettes": ("#FFFFFF", "#FFE4F1", "#FFE08A")},
    {"key": "teal-blue", "from": "#0B6E69", "to": "#0B5CAD", "silhouettes": ("#FFFFFF", "#E6FFFA", "#FFE08A")},
    {"key": "deep-green", "from": "#0B4D2C", "to": "#087A4B", "silhouettes": ("#FFFFFF", "#D8F5E3", "#FFE08A")},
    {"key": "red-orange", "from": "#9F1D24", "to": "#B84A0E", "silhouettes": ("#FFFFFF", "#FFE4E6", "#FFE08A")},
    {"key": "navy-teal", "from": "#12304F", "to": "#0B6E69", "silhouettes": ("#FFFFFF", "#D9ECFF", "#FFE08A")},
    {"key": "violet-magenta", "from": "#4C1D95", "to": "#86198F", "silhouettes": ("#FFFFFF", "#F3E8FF", "#FFE08A")},
    {"key": "amber-red", "from": "#B45309", "to": "#991B1B", "silhouettes": ("#FFFFFF", "#FFF4D6", "#FFE08A")},
    {"key": "sky-teal", "from": "#0369A1", "to": "#0F766E", "silhouettes": ("#FFFFFF", "#E0F2FE", "#FFE08A")},
    {"key": "purple-indigo", "from": "#581C87", "to": "#1E3A8A", "silhouettes": ("#FFFFFF", "#F3E8FF", "#FFE08A")},
    {"key": "emerald-lime", "from": "#065F46", "to": "#3F6212", "silhouettes": ("#FFFFFF", "#D8F5E3", "#FFE08A")},
    {"key": "coral-pink", "from": "#9F1239", "to": "#BE185D", "silhouettes": ("#FFFFFF", "#FFE4E6", "#FFE08A")},
    {"key": "charcoal-blue", "from": "#1F2937", "to": "#1E40AF", "silhouettes": ("#FFFFFF", "#E5E7EB", "#FFE08A")},
    {"key": "brown-amber", "from": "#5B3418", "to": "#92400E", "silhouettes": ("#FFFFFF", "#FFF4D6", "#FFE08A")},
    {"key": "mint-blue", "from": "#A7F3D0", "to": "#93C5FD", "silhouettes": ("#102A43", "#0B2B24", "#1F2937")},
    {"key": "indigo-teal", "from": "#312E81", "to": "#115E59", "silhouettes": ("#FFFFFF", "#E0E7FF", "#FFE08A")},
    {"key": "magenta-violet", "from": "#9D174D", "to": "#5B21B6", "silhouettes": ("#FFFFFF", "#FCE7F3", "#FFE08A")},
    {"key": "orange-yellow", "from": "#C2410C", "to": "#EAB308", "silhouettes": ("#101418", "#2B1400", "#3B1A00")},
    {"key": "deep-green-teal", "from": "#064E3B", "to": "#115E59", "silhouettes": ("#FFFFFF", "#D8F5E3", "#FFE08A")},
    {"key": "cobalt-sky", "from": "#1D4ED8", "to": "#0369A1", "silhouettes": ("#FFFFFF", "#E0F2FE", "#FFE08A")},
    {"key": "plum-rose", "from": "#6B21A8", "to": "#9F1239", "silhouettes": ("#FFFFFF", "#F3E8FF", "#FFE08A")},
    {"key": "slate-violet", "from": "#334155", "to": "#4C1D95", "silhouettes": ("#FFFFFF", "#E2E8F0", "#FFE08A")},
    {"key": "crimson-amber", "from": "#991B1B", "to": "#92400E", "silhouettes": ("#FFFFFF", "#FFF4D6", "#FFE08A")},
    {"key": "ocean-teal", "from": "#0E7490", "to": "#0F766E", "silhouettes": ("#FFFFFF", "#E0F2FE", "#FFE08A")},
    {"key": "forest-navy", "from": "#14532D", "to": "#1E3A8A", "silhouettes": ("#FFFFFF", "#D8F5E3", "#FFE08A")},
    {"key": "dusk-rose", "from": "#831843", "to": "#9F1239", "silhouettes": ("#FFFFFF", "#FCE7F3", "#FFE08A")},
    {"key": "peach-orange", "from": "#FDE68A", "to": "#FDBA74", "silhouettes": ("#102A43", "#2B2110", "#1F2937")},
    {"key": "lime-mint", "from": "#BEF264", "to": "#6EE7B7", "silhouettes": ("#102A43", "#0B2B24", "#1F2937")},
    {"key": "sky-lavender", "from": "#BAE6FD", "to": "#DDD6FE", "silhouettes": ("#102A43", "#1F2937", "#3B2A00")},
    {"key": "cream-sand", "from": "#FEF3C7", "to": "#FED7AA", "silhouettes": ("#102A43", "#2B2110", "#1F2937")},
)

GRADIENT_DIRECTIONS = (
    ("to-right", 90),
    ("to-bottom-right", 135),
    ("to-bottom", 180),
    ("to-bottom-left", 225),
    ("to-left", 270),
    ("to-top-left", 315),
    ("to-top", 0),
    ("to-top-right", 45),
)


class AvatarVariantExhausted(Exception):
    """Raised when no unused catalog variant remains for an account."""


MIN_CONTRAST_RATIO = 4.5


def _relative_luminance(hex_color: str) -> float:
    value = hex_color.lstrip("#")
    channels = [int(value[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [
        channel / 12.92 if channel <= 0.03928 else ((channel + 0.055) / 1.055) ** 2.4
        for channel in channels
    ]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast_ratio(first: str, second: str) -> float:
    lighter = max(_relative_luminance(first), _relative_luminance(second))
    darker = min(_relative_luminance(first), _relative_luminance(second))
    return (lighter + 0.05) / (darker + 0.05)


def _passes_contrast(silhouette: str, backgrounds: tuple[str, ...]) -> bool:
    return all(contrast_ratio(silhouette, background) >= MIN_CONTRAST_RATIO for background in backgrounds)


def _slug(hex_color: str) -> str:
    return hex_color.lstrip("#").lower()


@lru_cache(maxsize=1)
def catalog_variants() -> tuple[dict, ...]:
    """Return the ordered, deterministic catalog of unique avatar variants."""
    variants: list[dict] = []
    # Build explicitly so each entry carries every uniqueness property.
    for design in SILHOUETTE_DESIGNS:
        for bg in SOLID_BACKGROUNDS:
            for color in bg["silhouettes"]:
                if not _passes_contrast(color, (bg["color"],)):
                    continue
                variant_id = f"solid-{bg['key']}-{design}-{_slug(color)}"
                variants.append(
                    {
                        "id": variant_id,
                        "background_type": "solid",
                        "background_color": bg["color"],
                        "gradient_from": None,
                        "gradient_to": None,
                        "gradient_direction": None,
                        "gradient_angle": None,
                        "silhouette_color": color,
                        "silhouette_design": design,
                    }
                )
        for bg in GRADIENT_BACKGROUNDS:
            for direction, angle in GRADIENT_DIRECTIONS:
                for color in bg["silhouettes"]:
                    if not _passes_contrast(color, (bg["from"], bg["to"])):
                        continue
                    variant_id = (
                        f"gradient-{bg['key']}-{direction}-{design}-{_slug(color)}"
                    )
                    variants.append(
                        {
                            "id": variant_id,
                            "background_type": "gradient",
                            "background_color": None,
                            "gradient_from": bg["from"],
                            "gradient_to": bg["to"],
                            "gradient_direction": direction,
                            "gradient_angle": angle,
                            "silhouette_color": color,
                            "silhouette_design": design,
                        }
                    )
    ids = [variant["id"] for variant in variants]
    if len(ids) != len(set(ids)):
        raise RuntimeError("Avatar catalog contains duplicate variant identifiers.")
    return tuple(variants)


@lru_cache(maxsize=1)
def _catalog_by_id() -> dict[str, dict]:
    return {variant["id"]: variant for variant in catalog_variants()}


def variant_count() -> int:
    return len(catalog_variants())


def variant_by_id(variant_id: str) -> dict | None:
    return _catalog_by_id().get(variant_id or "")


def variant_payload(variant_id: str) -> dict | None:
    """Public, non-personal visual description of a stored variant."""
    variant = variant_by_id(variant_id)
    if variant is None:
        return None
    return dict(variant)


def is_variant_collision(exc: Exception, candidate: str, *, user_model) -> bool:
    message = str(exc).lower()
    if "uniq_avatar_variant" in message or "avatar_variant" in message:
        return True
    return user_model.objects.filter(avatar_variant=candidate).exists()


def pick_available_variant(*, exclude: set[str] | None = None, user_model=None) -> str:
    """Choose an unused catalog variant, checking the database first.

    This is a best-effort choice; the database unique constraint is the final
    guard and callers retry on a collision.
    """
    if user_model is None:
        from apps.accounts.models import User

        user_model = User
    used = set(
        user_model.objects.exclude(avatar_variant__isnull=True)
        .exclude(avatar_variant="")
        .values_list("avatar_variant", flat=True)
    )
    if exclude:
        used.update(exclude)
    available = [variant["id"] for variant in catalog_variants() if variant["id"] not in used]
    if not available:
        raise AvatarVariantExhausted(
            "No unused default avatar variants remain in the catalog. Extend the catalog before creating more accounts."
        )
    return secrets.choice(available)


def backfill_avatar_variants(user_model=None, *, batch_size: int = 500) -> int:
    """Assign distinct variants to every account that has none.

    Safe to run repeatedly: existing assignments are never changed and the
    profile photo, roles, permissions and all other account fields stay intact.
    Raises AvatarVariantExhausted before assigning duplicates if the catalog is
    exhausted.
    """
    if user_model is None:
        from apps.accounts.models import User

        user_model = User
    used = set(
        user_model.objects.exclude(avatar_variant__isnull=True)
        .exclude(avatar_variant="")
        .values_list("avatar_variant", flat=True)
    )
    available = [variant["id"] for variant in catalog_variants() if variant["id"] not in used]
    if not available:
        missing = user_model.objects.filter(avatar_variant__isnull=True).count() + user_model.objects.filter(
            avatar_variant=""
        ).count()
        if missing:
            raise AvatarVariantExhausted(
                "No unused default avatar variants remain for existing accounts."
            )
        return 0

    assigned = 0
    pending = list(
        user_model.objects.filter(avatar_variant__isnull=True).order_by("id").values_list("pk", flat=True)
    ) + list(
        user_model.objects.filter(avatar_variant="").order_by("id").values_list("pk", flat=True)
    )
    # Preserve id order across both null and empty values.
    pending = sorted(set(pending))
    if len(pending) > len(available):
        raise AvatarVariantExhausted(
            f"{len(pending)} accounts need avatars but only {len(available)} unused variants remain. Extend the catalog."
        )
    for index, pk in enumerate(pending):
        user_model.objects.filter(pk=pk).update(avatar_variant=available[index])
        assigned += 1
    return assigned
