"""Official participating institutions for the KIUT Cyber Competition."""

from dataclasses import dataclass

from apps.universities.models import University


@dataclass(frozen=True)
class OfficialUniversity:
    short_name: str
    name: str
    type: str


OFFICIAL_UNIVERSITIES = (
    OfficialUniversity("KIUT", "Kampala International University in Tanzania", University.Type.KIUT),
    OfficialUniversity("UDSM", "University of Dar es Salaam", University.Type.OTHER),
    OfficialUniversity("DIT", "Dar es Salaam Institute of Technology", University.Type.OTHER),
    OfficialUniversity("CBE", "College of Business Education", University.Type.OTHER),
    OfficialUniversity("IFM", "Institute of Finance Management", University.Type.OTHER),
    OfficialUniversity("Unique Academy", "Unique Academy", University.Type.OTHER),
)


def ensure_official_universities(*, update_existing: bool = False) -> tuple[list[University], int, int]:
    """Create missing official institutions without duplicating existing ones.

    Existing records are matched by short name first, then by full name. By
    default existing records are preserved; set update_existing=True only for
    an explicit maintenance command. Returns the universities in official
    order, the number created and the number updated. The model normalises
    short names to uppercase without spaces.
    """
    universities: list[University] = []
    created = 0
    updated = 0
    for item in OFFICIAL_UNIVERSITIES:
        normalized_short = "".join(item.short_name.split()).upper()
        university = University.objects.filter(short_name__iexact=normalized_short).first()
        if university is None:
            university = University.objects.filter(name__iexact=item.name).first()
        if university is None:
            university = University.objects.create(
                name=item.name,
                short_name=normalized_short,
                type=item.type,
                active=True,
            )
            created += 1
        elif update_existing:
            changed = False
            if university.name != item.name:
                university.name = item.name
                changed = True
            if university.short_name != normalized_short:
                university.short_name = normalized_short
                changed = True
            if university.type != item.type:
                university.type = item.type
                changed = True
            if not university.active:
                university.active = True
                changed = True
            if changed:
                university.save()
                updated += 1
        universities.append(university)
    return universities, created, updated
