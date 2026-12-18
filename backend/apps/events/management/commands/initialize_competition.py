"""Idempotent production initialization for the KIUT Cyber Competition.

Creates or updates the six official institutions, their per-event allocations
and the event itself. It never creates challenges, flags, submissions,
participants or administrators.
"""

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.audit import services as audit
from apps.events.models import Event
from apps.events.services import registration_open_blockers, validate_event_dates
from apps.universities.models import DEFAULT_ALLOCATION_LIMITS, UniversityAllocation
from apps.universities.official import ensure_official_universities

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


def _parse_aware(value: str, label: str):
    parsed = parse_datetime((value or "").strip())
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


class Command(BaseCommand):
    help = (
        "Initialize the KIUT Cyber Competition institutions, allocations and event. "
        "Repeated runs are safe and do not create challenges or participants."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--registration-opens-at",
            required=True,
            help="Registration opening date and time with timezone offset, for example 2027-01-10T08:00:00+03:00.",
        )
        parser.add_argument(
            "--registration-closes-at",
            required=True,
            help="Registration closing date and time with timezone offset, for example 2027-02-15T23:59:00+03:00.",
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
        opens = _parse_aware(options["registration_opens_at"], "Registration opening")
        closes = _parse_aware(options["registration_closes_at"], "Registration closing")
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

        universities, created, updated = ensure_official_universities()
        self.stdout.write(
            f"Institutions ready: {len(universities)} official, {created} created, {updated} updated."
        )

        event = Event.objects.select_for_update().filter(slug=options["slug"]).first()
        if event is not None and event.state not in (
            Event.State.DRAFT,
            Event.State.PUBLISHED,
            Event.State.REGISTRATION_OPEN,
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
            before = _snapshot(event)
            event.name = options["name"]
            event.description = options["description"]
            event.timezone = options["timezone"]
            event.registration_opens_at = opens
            event.registration_closes_at = closes
            event.starts_at = starts
            event.ends_at = ends
            event.competitor_capacity = None
            event.guest_capacity = None
            after = _snapshot(event)
            if before != after:
                event.save()
                audit.record(
                    actor=None,
                    action_code="event.updated",
                    target_type="event",
                    target_id=event.pk,
                    event_id=event.pk,
                    reason="Initialization command",
                    before=before,
                    after=after,
                )
                self.stdout.write(f"Event updated: {event.name} ({event.slug}).")
            else:
                self.stdout.write(f"Event already configured: {event.name} ({event.slug}).")

        allocations_created = 0
        for university in universities:
            competitor_limit, guest_limit = DEFAULT_ALLOCATION_LIMITS[university.type]
            _, was_created = UniversityAllocation.objects.get_or_create(
                event=event,
                university=university,
                defaults={
                    "competitor_limit": competitor_limit,
                    "guest_limit": guest_limit,
                },
            )
            allocations_created += int(was_created)
        self.stdout.write(
            f"Allocations ready: {len(universities)} official institutions, {allocations_created} created."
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
                self.stdout.write(
                    self.style.WARNING(
                        "Registration was not opened: " + "; ".join(blockers)
                    )
                )
            else:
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

        event.refresh_from_db()
        self.stdout.write(
            self.style.SUCCESS(
                f"Initialization complete: {event.name} is {event.state}. "
                "No challenges, flags, submissions or participants were created."
            )
        )
