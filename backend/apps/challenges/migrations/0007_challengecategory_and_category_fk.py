from django.db import migrations, models
from django.utils.text import slugify


OFFICIAL_CATEGORIES = [
    ("crypto", "Crypto", "Cryptography, encodings, ciphers, hashes and cryptographic analysis.", 0),
    ("web", "Web", "Web application security, HTTP, authentication, input validation and API security.", 1),
    ("pwn", "Pwn", "Binary exploitation, memory corruption, buffer overflows and program behaviour.", 2),
    ("forensic", "Forensic", "Digital forensics, file and metadata analysis, disk, memory and network evidence.", 3),
    ("osint", "OSINT", "Open-source intelligence, public information discovery and correlation.", 4),
    ("reversing", "Reversing", "Reverse engineering, executable and binary analysis, decompilation and disassembly.", 5),
    ("quantum", "Quantum", "Quantum computing, algorithms, circuits, cryptography and information concepts.", 6),
    ("blockchain", "Blockchain", "Smart contract analysis, blockchain transactions, Web3 security and protocol concepts.", 7),
]

LEGACY_NAME_ALIASES = {
    "web exploitation": "web",
    "cryptography": "crypto",
    "digital forensics": "forensic",
    "reverse engineering": "reversing",
    "binary exploitation (pwn)": "pwn",
    "binary exploitation": "pwn",
    "blockchain security": "blockchain",
    "steganography": "forensic",
    "network security": "forensic",
    "networking": "forensic",
    "incident response / dfir": "forensic",
    "incident response": "forensic",
    "dfir": "forensic",
}

# Ambiguous legacy categories are only remapped for challenges whose content
# clearly belongs to an official category. Other legacy rows are preserved on
# an inactive category for manual review.
LEGACY_SLUG_OVERRIDES = {
    "layers-of-welcome": "crypto",
    "qr-recovery": "forensic",
    "impossible-ledger": "forensic",
    "android-backup-leak": "forensic",
    "smali-pin-vault": "reversing",
    "firmware-forklift": "forensic",
    "mqtt-roadside": "forensic",
    "open-bucket-brief": "web",
    "cloudtrail-intruder": "forensic",
    "dropper-script-analysis": "reversing",
    "smart-contract-vault": "blockchain",
    "dns-txt-inspection": "forensic",
    "scripted-loyalty": "reversing",
}


def _target_official_slug(old_name: str, challenge_slug: str) -> str | None:
    lowered = (old_name or "").strip().lower()
    for slug, name, _description, _order in OFFICIAL_CATEGORIES:
        if lowered == slug or lowered == name.lower():
            return slug
    if challenge_slug in LEGACY_SLUG_OVERRIDES:
        return LEGACY_SLUG_OVERRIDES[challenge_slug]
    return LEGACY_NAME_ALIASES.get(lowered)


def migrate_categories(apps, schema_editor):
    Event = apps.get_model("events", "Event")
    Challenge = apps.get_model("challenges", "Challenge")
    ChallengeCategory = apps.get_model("challenges", "ChallengeCategory")

    for event in Event.objects.all().order_by("pk"):
        official_by_slug = {}
        for slug, name, description, order in OFFICIAL_CATEGORIES:
            category, _ = ChallengeCategory.objects.get_or_create(
                event_id=event.pk,
                slug=slug,
                defaults={
                    "name": name,
                    "description": description,
                    "order": order,
                    "is_active": True,
                },
            )
            official_by_slug[slug] = category

        legacy_by_value = {}
        for challenge in Challenge.objects.filter(event_id=event.pk).order_by("pk"):
            old_name = (challenge.category or "").strip() or "General"
            target_slug = _target_official_slug(old_name, challenge.slug)
            if target_slug is not None:
                category = official_by_slug[target_slug]
            else:
                key = old_name.lower()
                category = legacy_by_value.get(key)
                if category is None:
                    base_slug = slugify(old_name)[:50] or "legacy"
                    candidate = base_slug
                    suffix = 2
                    while ChallengeCategory.objects.filter(event_id=event.pk, slug=candidate).exists():
                        candidate = f"{base_slug[:44]}-legacy-{suffix}"
                        suffix += 1
                    category = ChallengeCategory.objects.create(
                        event_id=event.pk,
                        name=old_name[:60],
                        slug=candidate,
                        description="Preserved legacy category. Reassign challenges to an official category.",
                        order=900,
                        is_active=False,
                    )
                    legacy_by_value[key] = category
            challenge.category_ref_id = category.pk
            challenge.save(update_fields=["category_ref"])


def restore_category_names(apps, schema_editor):
    Challenge = apps.get_model("challenges", "Challenge")
    for challenge in Challenge.objects.select_related("category_ref").all().iterator():
        if challenge.category_ref_id:
            challenge.category = challenge.category_ref.name
        else:
            challenge.category = "General"
        challenge.save(update_fields=["category"])


class Migration(migrations.Migration):

    dependencies = [
        ("challenges", "0006_remove_challengetimer_challengetimer_running_state_consistency_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="ChallengeCategory",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=60)),
                ("slug", models.SlugField(max_length=60)),
                ("description", models.TextField(blank=True, default="")),
                ("order", models.PositiveSmallIntegerField(default=0)),
                ("is_active", models.BooleanField(default=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "event",
                    models.ForeignKey(
                        on_delete=models.PROTECT,
                        related_name="challenge_categories",
                        to="events.event",
                    ),
                ),
            ],
            options={
                "ordering": ["order", "id"],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("event", "slug"),
                        name="uniq_challenge_category_slug_per_event",
                    ),
                    models.UniqueConstraint(
                        fields=("event", "name"),
                        name="uniq_challenge_category_name_per_event",
                    ),
                ],
            },
        ),
        migrations.AddField(
            model_name="challenge",
            name="category_ref",
            field=models.ForeignKey(
                null=True,
                on_delete=models.PROTECT,
                related_name="+",
                to="challenges.challengecategory",
            ),
        ),
        migrations.RunPython(migrate_categories, restore_category_names),
        migrations.RemoveField(
            model_name="challenge",
            name="category",
        ),
        migrations.RenameField(
            model_name="challenge",
            old_name="category_ref",
            new_name="category",
        ),
        migrations.AlterField(
            model_name="challenge",
            name="category",
            field=models.ForeignKey(
                on_delete=models.PROTECT,
                related_name="challenges",
                to="challenges.challengecategory",
            ),
        ),
    ]
