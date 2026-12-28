"""Approved permission codes and administrator role bundles (D-10).

Permission codes are the enforcement unit. Roles are named bundles of codes.
`challenge.flag` is deliberately not part of any bundle; a Super Administrator
grants it individually.
"""

from django.db import models


class PermissionCode(models.TextChoices):
    EVENT_CONFIGURE = "event.configure", "Configure events"
    EVENT_TRANSITION = "event.transition", "Transition event state"
    UNIVERSITY_MANAGE = "university.manage", "Manage universities"
    ALLOCATION_MANAGE = "allocation.manage", "Manage university allocations"
    REGISTRATION_REVIEW = "registration.review", "Review registrations"
    REGISTRATION_DECIDE = "registration.decide", "Decide registrations"
    PARTICIPANT_MANAGE = "participant.manage", "Manage participant accounts"
    CHALLENGE_MANAGE = "challenge.manage", "Manage challenges"
    CHALLENGE_FILE = "challenge.file", "Manage challenge attachments"
    CHALLENGE_FLAG = "challenge.flag", "Manage challenge flags"
    HINT_MANAGE = "hint.manage", "Manage hints"
    SCORING_CONFIGURE = "scoring.configure", "Configure scoring"
    SCORING_ADJUST = "scoring.adjust", "Adjust scores"
    SUBMISSION_MONITOR = "submission.monitor", "Monitor submissions"
    LEADERBOARD_MANAGE = "leaderboard.manage", "Manage leaderboard and results"
    ANNOUNCEMENT_PUBLISH = "announcement.publish", "Publish announcements"
    TICKET_MANAGE = "ticket.manage", "Manage tickets"
    CHECKIN_PERFORM = "checkin.perform", "Perform venue check-in"
    AUDIT_READ = "audit.read", "Read the audit log"
    ADMIN_MANAGE = "admin.manage", "Grant or revoke administrator roles"
    CERTIFICATE_MANAGE = "certificate.manage", "Manage certificate eligibility and issuance"


class RoleName(models.TextChoices):
    SUPER_ADMINISTRATOR = "Super Administrator", "Super Administrator"
    COMPETITION_MANAGER = "Competition Manager", "Competition Manager"
    REGISTRATION_VERIFIER = "Registration Verifier", "Registration Verifier"
    REGISTRATION_APPROVER = "Registration Approver", "Registration Approver"
    CHALLENGE_MANAGER = "Challenge Manager", "Challenge Manager"
    SCORING_ADMINISTRATOR = "Scoring Administrator", "Scoring Administrator"
    VENUE_CHECKIN_OPERATOR = "Venue Check-in Operator", "Venue Check-in Operator"
    AUDITOR = "Auditor", "Auditor"
    SYSTEM_ADMINISTRATOR = "System Administrator", "System Administrator"
    REGISTRATION_MANAGER = "Registration Manager", "Registration Manager"
    TICKET_CHECKIN_OPERATOR = "Ticket Check-in Operator", "Ticket Check-in Operator"
    CERTIFICATE_MANAGER = "Certificate Manager", "Certificate Manager"
    ANNOUNCEMENT_MANAGER = "Announcement Manager", "Announcement Manager"


ROLE_BUNDLES = {
    RoleName.SUPER_ADMINISTRATOR: frozenset(
        {
            PermissionCode.ADMIN_MANAGE,
            PermissionCode.AUDIT_READ,
            PermissionCode.EVENT_CONFIGURE,
            PermissionCode.EVENT_TRANSITION,
            PermissionCode.UNIVERSITY_MANAGE,
            PermissionCode.ALLOCATION_MANAGE,
            PermissionCode.REGISTRATION_REVIEW,
            PermissionCode.REGISTRATION_DECIDE,
            PermissionCode.PARTICIPANT_MANAGE,
            PermissionCode.CHALLENGE_MANAGE,
            PermissionCode.CHALLENGE_FILE,
            PermissionCode.HINT_MANAGE,
            PermissionCode.SCORING_CONFIGURE,
            PermissionCode.SCORING_ADJUST,
            PermissionCode.SUBMISSION_MONITOR,
            PermissionCode.LEADERBOARD_MANAGE,
            PermissionCode.ANNOUNCEMENT_PUBLISH,
            PermissionCode.TICKET_MANAGE,
            PermissionCode.CHECKIN_PERFORM,
            PermissionCode.CERTIFICATE_MANAGE,
        }
    ),
    RoleName.COMPETITION_MANAGER: frozenset(
        {
            PermissionCode.EVENT_CONFIGURE,
            PermissionCode.EVENT_TRANSITION,
            PermissionCode.UNIVERSITY_MANAGE,
            PermissionCode.ALLOCATION_MANAGE,
            PermissionCode.ANNOUNCEMENT_PUBLISH,
            PermissionCode.SUBMISSION_MONITOR,
            PermissionCode.LEADERBOARD_MANAGE,
        }
    ),
    RoleName.REGISTRATION_VERIFIER: frozenset({PermissionCode.REGISTRATION_REVIEW}),
    RoleName.REGISTRATION_APPROVER: frozenset(
        {PermissionCode.REGISTRATION_REVIEW, PermissionCode.REGISTRATION_DECIDE}
    ),
    RoleName.CHALLENGE_MANAGER: frozenset(
        {
            PermissionCode.CHALLENGE_MANAGE,
            PermissionCode.CHALLENGE_FILE,
            PermissionCode.HINT_MANAGE,
        }
    ),
    RoleName.SCORING_ADMINISTRATOR: frozenset(
        {
            PermissionCode.SCORING_CONFIGURE,
            PermissionCode.SCORING_ADJUST,
            PermissionCode.SUBMISSION_MONITOR,
            PermissionCode.LEADERBOARD_MANAGE,
        }
    ),
    RoleName.VENUE_CHECKIN_OPERATOR: frozenset({PermissionCode.CHECKIN_PERFORM}),
    RoleName.AUDITOR: frozenset({PermissionCode.AUDIT_READ}),
    RoleName.SYSTEM_ADMINISTRATOR: frozenset(
        {
            PermissionCode.EVENT_CONFIGURE,
            PermissionCode.EVENT_TRANSITION,
            PermissionCode.UNIVERSITY_MANAGE,
            PermissionCode.ALLOCATION_MANAGE,
            PermissionCode.REGISTRATION_REVIEW,
            PermissionCode.REGISTRATION_DECIDE,
            PermissionCode.PARTICIPANT_MANAGE,
            PermissionCode.CHALLENGE_MANAGE,
            PermissionCode.CHALLENGE_FILE,
            PermissionCode.HINT_MANAGE,
            PermissionCode.SCORING_CONFIGURE,
            PermissionCode.SCORING_ADJUST,
            PermissionCode.SUBMISSION_MONITOR,
            PermissionCode.LEADERBOARD_MANAGE,
            PermissionCode.ANNOUNCEMENT_PUBLISH,
            PermissionCode.TICKET_MANAGE,
            PermissionCode.CHECKIN_PERFORM,
            PermissionCode.CERTIFICATE_MANAGE,
        }
    ),
    RoleName.REGISTRATION_MANAGER: frozenset(
        {
            PermissionCode.REGISTRATION_REVIEW,
            PermissionCode.REGISTRATION_DECIDE,
            PermissionCode.PARTICIPANT_MANAGE,
        }
    ),
    RoleName.TICKET_CHECKIN_OPERATOR: frozenset(
        {PermissionCode.CHECKIN_PERFORM, PermissionCode.TICKET_MANAGE}
    ),
    RoleName.CERTIFICATE_MANAGER: frozenset({PermissionCode.CERTIFICATE_MANAGE}),
    RoleName.ANNOUNCEMENT_MANAGER: frozenset({PermissionCode.ANNOUNCEMENT_PUBLISH}),
}

ALL_PERMISSION_CODES = frozenset(code.value for code in PermissionCode)
BUNDLE_PERMISSION_CODES = frozenset().union(*ROLE_BUNDLES.values())
assert len(ALL_PERMISSION_CODES) == 21
assert BUNDLE_PERMISSION_CODES == ALL_PERMISSION_CODES - {PermissionCode.CHALLENGE_FLAG}
assert set(ROLE_BUNDLES.keys()) == set(RoleName.values)


def role_bundles_payload() -> dict:
    return {
        str(role): sorted(str(code) for code in codes)
        for role, codes in ROLE_BUNDLES.items()
    }
