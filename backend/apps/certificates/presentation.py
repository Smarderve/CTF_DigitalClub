"""Shared certificate wording, titles and signatory rules.

The same definitions are used by issuance, public verification and PDF artwork
so every certificate category stays consistent.
"""

COMPETITOR_TYPE = "COMPETITOR_PARTICIPATION"
WINNER_TYPE = "WINNER"
GUEST_TYPE = "GUEST_ATTENDANCE"

CERTIFICATE_TITLES = {
    COMPETITOR_TYPE: "Certificate of Participation",
    GUEST_TYPE: "Certificate of Appreciation",
    WINNER_TYPE: "Certificate of Achievement",
}

PRESENTATION_LINES = {
    COMPETITOR_TYPE: "This certificate is proudly presented to",
    GUEST_TYPE: "This certificate is presented to",
    WINNER_TYPE: "This certificate is proudly presented to",
}

KICKERS = {
    COMPETITOR_TYPE: "INTER-UNIVERSITY CYBERSECURITY COMPETITION",
    GUEST_TYPE: "GUEST AND PARTNER RECOGNITION",
    WINNER_TYPE: "OFFICIAL COMPETITION AWARD",
}

POSITION_LABELS = {
    1: "First Place",
    2: "Second Place",
    3: "Third Place",
}

POSITION_UPPER = {
    1: "FIRST PLACE",
    2: "SECOND PLACE",
    3: "THIRD PLACE",
}

CATEGORY_LABELS = {
    "COMPETITOR": "Competitor",
    "GUEST": "Guest Attendee",
}

FALLBACK_SIGNATORIES = [
    {"name": "", "role": "Authorised Signatory"},
    {"name": "", "role": "Event Coordinator"},
]


def build_wording(certificate_type: str, event_name: str, position: int | None = None) -> str:
    event = (event_name or "").strip() or "KIUT Cyber Competition"
    if certificate_type == WINNER_TYPE:
        if position not in POSITION_UPPER:
            raise ValueError("A verified winner position is required.")
        return (
            f"For achieving {POSITION_UPPER[position]} in {event}, in recognition of outstanding "
            "technical performance, cybersecurity knowledge and problem-solving excellence."
        )
    if certificate_type == GUEST_TYPE:
        return (
            f"In recognition of your presence as a guest at {event}, and your support in promoting "
            "cybersecurity awareness, collaboration and technological innovation."
        )
    return (
        f"In recognition of participation in {event}, an inter-university cybersecurity competition "
        "organized by KIUT Digital Club, demonstrating engagement in cybersecurity learning, "
        "technical problem-solving and collaboration."
    )


def build_signatories(event) -> list[dict]:
    """Snapshot only signatories that are actually configured on the event.

    When an event has no recorded signatories, the certificate keeps labelled
    signature lines without inventing any person's name or job title.
    """
    signatories: list[dict] = []
    administrator = getattr(event, "responsible_administrator", None)
    if administrator is not None and (getattr(administrator, "full_name", "") or "").strip():
        signatories.append(
            {"name": administrator.full_name.strip(), "role": "Responsible Administrator"}
        )
    contact_name = (getattr(event, "leadership_contact_name", "") or "").strip()
    if contact_name:
        signatories.append({"name": contact_name, "role": "Event Coordinator"})
    if not signatories:
        return [dict(item) for item in FALLBACK_SIGNATORIES]
    return signatories[:2]


def signatory_designations(signatories: list[dict] | None) -> list[str]:
    entries = signatories or FALLBACK_SIGNATORIES
    return [entry.get("role", "") for entry in entries]
