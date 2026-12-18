"""Idempotent production initialization for the KIUT Cyber Competition.

Creates the six official institutions, their per-event allocations and the
event when they do not exist. Existing records are preserved and validated.
It never creates challenges, flags, submissions, participants or
administrators.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.audit import services as audit
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.events.services import registration_open_blockers, validate_event_dates
from apps.universities.models import DEFAULT_ALLOCATION_LIMITS, University, UniversityAllocation
from apps.universities.official import OFFICIAL_UNIVERSITIES, ensure_official_universities

EVENT_NAME = "KIUT Cyber Competition"
EVENT_SLUG = "kiut-cyber-competition"
EVENT_TIMEZONE = "Africa/Dar_es_Salaam"
DEFAULT_STARTS_AT = "2027-02-20T08:00:00+03:00"
DEFAULT_ENDS_AT = "2027-02-20T20:00:00+03:00"
EVENT_DESCRIPTION = (
    "KIUT Cyber Competition brings together cybersecurity students from participating "
    "institutions to demonstrate practical cybersecurity skills, build relationships, "
    "exchange knowledge, and connect with technology professionals and sponsors. "
    "This is an individual cybersecurity competition organized by KIUT Digital Club."
)
REQUIRED_CHALLENGER_LIMIT = 5


def _parse_aware(value: str | None, label: str):
    if value is None or not value.strip():
        return None
    parsed = parse_datetime(value.strip())
    if parsed is None:
        raise CommandError(f"{label} must be an ISO 8601 date and time.")
    if timezone.is_naive(parsed):
        raise CommandError(f"{label} must include a timezone offset, for example +03:00.")
    return parsed


def _snapshot(event: Event) -> dict:
    return {
        "name": event.name,
        "slug": event.slug,
        "description": event.description,
        "timezone": event.timezone,
        "registration_opens_at": event.registration_opens_at.isoformat() if event.registration_opens_at else None,
        "registration_closes_at": event.registration_closes_at.isoformat() if event.registration_closes_at else None,
        "starts_at": event.starts_at.isoformat() if event.starts_at else None,
        "ends_at": event.ends_at.isoformat() if event.ends_at else None,
        "competitor_capacity": event.competitor_capacity,
        "guest_capacity": event.guest_capacity,
    }


def _validate_institutions(universities: list[University]) -> None:
    by_short = {item.short_name: item for item in universities}
    for expected in OFFICIAL_UNIVERSITIES:
        normalized_short = "".join(expected.short_name.split()).upper()
        university = by_short.get(normalized_short)
        if university is None:
            raise CommandError(f"Official institution {expected.short_name} is missing after initialization.")
        if university.name != expected.name or university.type != expected.type or not university.active:
            raise CommandError(
                f"Existing institution {expected.short_name} differs from the approved configuration. "
                "It was not overwritten. Update it through the admin UI or resolve the conflict first."
            )


class Command(BaseCommand):
    help = (
        "Initialize the KIUT Cyber Competition institutions, allocations and event. "
        "Repeated runs are safe, preserve existing records and do not create challenges or participants."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--registration-opens-at",
            default=None,
            help=(
                "Optional registration opening date and time with timezone offset. "
                "Defaults to the current time so registration opens immediately."
            ),
        )
        parser.add_argument(
            "--registration-closes-at",
            default=None,
            help=(
                "Optional registration closing date and time with timezone offset. "
                "Leave empty to keep registration open until an administrator closes it."
            ),
        )
        parser.add_argument("--starts-at", default=DEFAULT_STARTS_AT, help="Event start with timezone offset.")
        parser.add_argument("--ends-at", default=DEFAULT_ENDS_AT, help="Event end with timezone offset.")
        parser.add_argument("--name", default=EVENT_NAME)
        parser.add_argument("--slug", default=EVENT_SLUG)
        parser.add_argument("--timezone", default=EVENT_TIMEZONE)
        parser.add_argument("--description", default=EVENT_DESCRIPTION)

    @transaction.atomic
    def handle(self, *args, **options):
        now = timezone.now()
        opens = _parse_aware(options.get("registration_opens_at"), "Registration opening") or now
        closes = _parse_aware(options.get("registration_closes_at"), "Registration closing")
        starts = _parse_aware(options["starts_at"], "Event start")
        ends = _parse_aware(options["ends_at"], "Event end")

        errors = validate_event_dates(
            {
                "registration_opens_at": opens,
                "registration_closes_at": closes,
                "starts_at": starts,
                "ends_at": ends,
            },
            require_all=True,
        )
        if errors:
            details = "; ".join(f"{field}: {' '.join(messages)}" for field, messages in errors.items())
            raise CommandError(f"Invalid event dates: {details}")

        challenges_before = Challenge.objects.count()

        universities, created, updated = ensure_official_universities(update_existing=False)
        existing_universities = len(universities) - created
        self.stdout.write(
            f"Institutions: {len(universities)} official, {created} created, "
            f"{existing_universities} already existed (preserved)."
        )
        _validate_institutions(universities)

        event = Event.objects.select_for_update().filter(slug=options["slug"]).first()
        event_created = False
        if event is not None and event.state not in (
            Event.State.DRAFT,
            Event.State.PUBLISHED,
            Event.State.REGISTRATION_OPEN,
            Event.State.REGISTRATION_CLOSED,
        ):
            raise CommandError(
                f"Event {event.slug} is in state {event.state}; initialization will not change it."
            )

        if event is None:
            event = Event.objects.create(
                name=options["name"],
                slug=options["slug"],
                description=options["description"],
                timezone=options["timezone"],
                registration_opens_at=opens,
                registration_closes_at=closes,
                starts_at=starts,
                ends_at=ends,
                competitor_capacity=None,
                guest_capacity=None,
                state=Event.State.DRAFT,
            )
            event_created = True
            audit.record(
                actor=None,
                action_code="event.created",
                target_type="event",
                target_id=event.pk,
                event_id=event.pk,
                reason="Initialization command",
                after=_snapshot(event),
            )
            self.stdout.write(f"Event created: {event.name} ({event.slug}).")
        else:
            _validate_existing_event(
                event,
                expected_name=options["name"],
                expected_timezone=options["timezone"],
                expected_starts=starts,
                expected_ends=ends,
                expected_closes=closes,
                now=now,
            )
            self.stdout.write(f"Event already existed (preserved): {event.name} ({event.slug}).")

        allocations_created = 0
        allocations_existing = 0
        for university in universities:
            competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
            allocation, was_created = UniversityAllocation.objects.get_or_create(
                event=event,
                university=university,
                defaults={
                    "competitor_limit": competitor_limit,
                    "guest_limit": guest_limit,
                },
            )
            if was_created:
                allocations_created += 1
                audit.record(
                    actor=None,
                    action_code="allocation.updated",
                    target_type="allocation",
                    target_id=allocation.pk,
                    event_id=event.pk,
                    reason="Initialization command",
                    after={
                        "university_id": university.pk,
                        "competitor_limit": allocation.competitor_limit,
                        "guest_limit": allocation.guest_limit,
                    },
                )
            else:
                allocations_existing += 1
            if allocation.competitor_limit != REQUIRED_CHALLENGER_LIMIT:
                raise CommandError(
                    f"Allocation for {university.short_name} has competitor_limit="
                    f"{allocation.competitor_limit}; the approved configuration needs "
                    f"{REQUIRED_CHALLENGER_LIMIT}. Existing data was not overwritten."
                )
        self.stdout.write(
            f"Allocations: {len(universities)} official institutions, {allocations_created} created, "
            f"{allocations_existing} already existed (preserved)."
        )

        if event.state == Event.State.DRAFT:
            previous = event.state
            event.state = Event.State.PUBLISHED
            event.published_at = event.published_at or now
            event.save(update_fields=["state", "published_at", "updated_at"])
            audit.record(
                actor=None,
                action_code="event.transitioned",
                target_type="event",
                target_id=event.pk,
                event_id=event.pk,
                reason="Initialization command",
                before={"state": previous},
                after={"state": event.state},
            )
            self.stdout.write("Event published.")

        if event.state == Event.State.PUBLISHED:
            blockers = registration_open_blockers(event, now)
            if blockers:
                raise CommandError(
                    "Registration could not be opened: " + "; ".join(blockers)
                )
            previous = event.state
            event.state = Event.State.REGISTRATION_OPEN
            event.save(update_fields=["state", "updated_at"])
            audit.record(
                actor=None,
                action_code="event.transitioned",
                target_type="event",
                target_id=event.pk,
                event_id=event.pk,
                reason="Initialization command",
                before={"state": previous},
                after={"state": event.state},
            )
            self.stdout.write("Registration opened.")
        elif event.state == Event.State.REGISTRATION_CLOSED:
            self.stdout.write("Registration is already closed by an administrator and was not reopened.")
        else:
            self.stdout.write("Registration is already open.")

        event.refresh_from_db()
        _validate_final_state(
            event,
            universities,
            now,
            closes,
            expected_name=options["name"],
            expected_timezone=options["timezone"],
            expected_starts=starts,
            expected_ends=ends,
            challenges_before=challenges_before,
        )
        self.stdout.write(
            self.style.SUCCESS(
                f"Initialization complete: {event.name} is {event.state}; "
                f"registration_open={event.registration_window_open(now)}. "
                "No challenges, flags, submissions or participants were created."
            )
        )


def _validate_existing_event(
    event: Event,
    *,
    expected_name: str,
    expected_timezone: str,
    expected_starts,
    expected_ends,
    expected_closes,
    now,
) -> None:
    conflicts: list[str] = []
    if event.name != expected_name:
        conflicts.append(f"name={event.name!r} (expected {expected_name!r})")
    if event.timezone != expected_timezone:
        conflicts.append(f"timezone={event.timezone!r} (expected {expected_timezone!r})")
    if event.starts_at != expected_starts:
        conflicts.append("starts_at differs from the approved configuration")
    if event.ends_at != expected_ends:
        conflicts.append("ends_at differs from the approved configuration")
    if event.competitor_capacity is not None or event.guest_capacity is not None:
        conflicts.append("event-wide capacity is set; initialization will not change it")
    if event.registration_opens_at is None or event.registration_opens_at > now:
        conflicts.append("registration opening date is missing or in the future")
    if event.registration_closes_at != expected_closes:
        conflicts.append(
            "registration closing date differs; existing event data was not overwritten"
        )
    if conflicts:
        raise CommandError(
            f"Existing event {event.slug} conflicts with the approved configuration: "
            + "; ".join(conflicts)
            + ". Existing data was not overwritten."
        )


def _validate_final_state(
    event: Event,
    universities: list[University],
    now,
    expected_closes,
    *,
    expected_name: str,
    expected_timezone: str,
    expected_starts,
    expected_ends,
    challenges_before: int,
) -> None:
    if event.name != expected_name:
        raise CommandError("Event name validation failed.")
    if event.timezone != expected_timezone:
        raise CommandError("Event timezone validation failed.")
    if event.starts_at != expected_starts or event.ends_at != expected_ends:
        raise CommandError("Event date validation failed.")
    active_official = University.objects.filter(
        pk__in=[item.pk for item in universities], active=True
    ).count()
    if active_official != len(OFFICIAL_UNIVERSITIES):
        raise CommandError("Not all six official institutions are active.")
    allocations = list(
        UniversityAllocation.objects.filter(event=event, university__in=universities).select_related("university")
    )
    if len(allocations) != len(OFFICIAL_UNIVERSITIES):
        raise CommandError("Not all six official institution allocations exist for the event.")
    total_challenger = 0
    for allocation in allocations:
        if allocation.competitor_limit != REQUIRED_CHALLENGER_LIMIT:
            raise CommandError(
                f"Allocation for {allocation.university.short_name} must have "
                f"{REQUIRED_CHALLENGER_LIMIT} Challenger slots."
            )
        total_challenger += allocation.competitor_limit
    if total_challenger != REQUIRED_CHALLENGER_LIMIT * len(OFFICIAL_UNIVERSITIES):
        raise CommandError("Total Challenger allocation must be 30 slots.")
    if event.registration_closes_at != expected_closes:
        raise CommandError("Registration closing date does not match the requested configuration.")
    if event.state == Event.State.REGISTRATION_OPEN and not event.registration_window_open(now):
        raise CommandError("Event state is open but the registration window is not open.")
    if Challenge.objects.count() != challenges_before:
        raise CommandError("Initialization unexpectedly changed the challenge catalogue.")
