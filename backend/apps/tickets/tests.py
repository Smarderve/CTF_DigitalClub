import hashlib
from datetime import timedelta

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import User
from apps.accounts.roles import RoleName
from apps.accounts.services import mark_email_verified
from apps.audit.models import AuditLog
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.tickets import services
from apps.tickets.models import CheckIn, Ticket


class TicketSecurityTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="ticket-event")
        self.event.starts_at = timezone.now() - timedelta(hours=1)
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)

    def make_approved(self, email, username, reg_no, *, verified=True, audience="COMPETITOR"):
        user = self.make_participant(
            email,
            category=audience,
            university=self.kiut,
            registration_number=reg_no,
            email_verified=verified,
        )
        user.username = username
        user.full_name = f"{username.title()} Participant"
        user.save(update_fields=["username", "full_name"])
        registration = Registration.objects.create(
            event=self.event,
            user=user,
            university=self.kiut,
            audience=audience,
            status=RegistrationStatus.APPROVED,
            registration_number=reg_no,
            registration_number_normalized=reg_no,
        )
        return user, registration

    def test_ticket_is_available_without_email_verification_and_is_owner_scoped(self):
        unverified, reg = self.make_approved("unverified@example.ac.tz", "unverified", "REG/UNV", verified=False)
        ticket = services.issue_ticket_for_registration(reg)
        client = self.participant_client(unverified)

        self.assertEqual(APIClient().get("/api/v1/tickets/").status_code, 401)
        blocked = client.get("/api/v1/tickets/")
        self.assertEqual(blocked.status_code, 200, blocked.content)
        data = blocked.json()
        self.assertEqual(
            data["eligibility"],
            {"account_created": True, "email_verified": False, "ticket_eligible": True},
        )
        self.assertEqual(data["message"], "")
        item = data["results"][0]
        self.assertEqual(item["full_name"], unverified.full_name)
        self.assertEqual(item["username"], "unverified")
        self.assertEqual(item["email"], unverified.email)
        self.assertEqual(item["phone_number"], unverified.phone_number)
        self.assertEqual(item["university"], "KIUT")
        self.assertEqual(item["participation_category"], "Competitor")
        self.assertEqual(client.get(f"/api/v1/tickets/{ticket.pk}/").status_code, 200)
        self.assertEqual(client.get(f"/api/v1/tickets/{ticket.pk}/qr.png").status_code, 200)

        # Email verification stays informational only and never blocks the ticket.
        mark_email_verified(unverified)
        payload = client.get("/api/v1/tickets/").json()
        self.assertTrue(payload["eligibility"]["email_verified"])
        self.assertTrue(payload["eligibility"]["ticket_eligible"])
        item = payload["results"][0]
        token = item["token"]
        self.assertIn("<svg", item["qr_svg"])
        self.assertTrue(item["qr_png_url"].endswith("/qr.png"))
        self.assertNotIn(unverified.email, token)
        self.assertNotIn(unverified.full_name, token)
        self.assertNotIn("KIUT", token)
        self.assertNotEqual(ticket.token_hash, token)
        self.assertEqual(Ticket.objects.get(pk=ticket.pk).token_hash, hashlib.sha256(token.encode()).hexdigest())
        self.assertNotIn(token, str(Ticket.objects.get(pk=ticket.pk).__dict__))

        png = client.get(item["qr_png_url"])
        self.assertEqual(png.status_code, 200, png.content[:200])
        self.assertEqual(png["Content-Type"], "image/png")
        body = b"".join(png.streaming_content) if png.streaming else png.content
        self.assertTrue(body.startswith(b"\x89PNG\r\n\x1a\n"))
        width = int.from_bytes(body[16:20], "big")
        height = int.from_bytes(body[20:24], "big")
        self.assertGreaterEqual(width, 800)
        self.assertEqual(width, height)

        # A second verified participant gets a different credential and cannot read this ticket.
        other, other_reg = self.make_approved("otherticket@example.ac.tz", "otherticket", "REG/OTH")
        other_ticket = services.issue_ticket_for_registration(other_reg)
        other_client = self.participant_client(other)
        other_item = other_client.get("/api/v1/tickets/").json()["results"][0]
        self.assertNotEqual(other_item["token"], token)
        self.assertEqual(other_client.get(f"/api/v1/tickets/{ticket.pk}/").status_code, 404)
        self.assertEqual(other_client.get(f"/api/v1/tickets/{ticket.pk}/qr.png").status_code, 404)
        self.assertEqual(client.get(f"/api/v1/tickets/{other_ticket.pk}/").status_code, 404)
        self.assertEqual(client.get(f"/api/v1/tickets/{other_ticket.pk}/qr.png").status_code, 404)

    def test_scanner_valid_invalid_repeat_ineligible_and_audit(self):
        operator = self.make_admin("scanner@example.ac.tz", role=RoleName.VENUE_CHECKIN_OPERATOR)
        operator_client = self.admin_client(operator)
        attendee, reg = self.make_approved("attendee@example.ac.tz", "attendee", "REG/ATD")
        ticket = services.issue_ticket_for_registration(reg)
        owner_client = self.participant_client(attendee)
        token = owner_client.get("/api/v1/tickets/").json()["results"][0]["token"]

        # Ordinary participants and administrators without checkin.perform are refused.
        self.assertEqual(self.api_post(owner_client, "/api/v1/checkin/", {"token": token}).status_code, 403)
        manager = self.make_admin("notscanner@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        manager_client = self.admin_client(manager)
        self.assertEqual(self.api_post(manager_client, "/api/v1/checkin/", {"token": token}).status_code, 403)
        self.assertIn(APIClient().post("/api/v1/checkin/", {"token": token}, format="json").status_code, (401, 403))

        valid = self.api_post(operator_client, "/api/v1/checkin/", {"token": token})
        self.assertEqual(valid.status_code, 200, valid.content)
        result = valid.json()
        self.assertEqual(result["result"], "VALID")
        details = result["ticket"]
        self.assertEqual(details["full_name"], attendee.full_name)
        self.assertEqual(details["username"], "attendee")
        self.assertEqual(details["email"], attendee.email)
        self.assertEqual(details["university"], "KIUT")
        self.assertEqual(details["participation_category"], "Competitor")
        self.assertEqual(details["status"], "CHECKED_IN")
        self.assertEqual(details["check_in_status"], "Checked in")
        self.assertTrue(details["checked_in_at"])
        self.assertEqual(CheckIn.objects.filter(ticket=ticket).count(), 1)
        self.assertTrue(
            AuditLog.objects.filter(
                actor=operator, action_code="ticket.checked_in", target_id=str(ticket.pk), outcome="SUCCESS"
            ).exists()
        )

        replay = self.api_post(operator_client, "/api/v1/checkin/", {"token": token})
        self.assertEqual(replay.status_code, 409)
        self.assertEqual(replay.json()["error"]["code"], "ALREADY_CHECKED_IN")
        replay_details = replay.json()["error"]["details"]
        self.assertEqual(replay_details["result"], "ALREADY_CHECKED_IN")
        self.assertEqual(replay_details["ticket"]["full_name"], attendee.full_name)
        self.assertTrue(replay_details["checked_in_at"])
        self.assertEqual(CheckIn.objects.filter(ticket=ticket).count(), 1)
        self.assertTrue(
            AuditLog.objects.filter(
                actor=operator, action_code="ticket.checkin_refused", target_id=str(ticket.pk), outcome="REFUSED"
            ).exists()
        )

        invalid = self.api_post(operator_client, "/api/v1/checkin/", {"token": "not-a-ticket"})
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(invalid.json()["error"]["code"], "INVALID_CREDENTIAL")
        self.assertEqual(invalid.json()["error"]["details"]["result"], "INVALID_CREDENTIAL")

        unknown_token = f"{'A' * 24}.{'a' * 32}"
        unknown = self.api_post(operator_client, "/api/v1/checkin/", {"token": unknown_token})
        self.assertEqual(unknown.status_code, 404)
        self.assertEqual(unknown.json()["error"]["code"], "UNKNOWN_TICKET")
        self.assertEqual(unknown.json()["error"]["details"]["result"], "UNKNOWN_TICKET")

        # Revoked old ticket is refused with the attendee shown for desk handling.
        revoked_user, revoked_reg = self.make_approved("revoked@example.ac.tz", "revoked", "REG/REV")
        revoked_ticket = services.issue_ticket_for_registration(revoked_reg)
        revoked_token = self.participant_client(revoked_user).get("/api/v1/tickets/").json()["results"][0]["token"]
        super_admin = self.make_admin("ticketsuper@example.ac.tz")
        services.reissue_ticket(super_admin, revoked_reg.pk)
        revoked = self.api_post(operator_client, "/api/v1/checkin/", {"token": revoked_token})
        self.assertEqual(revoked.status_code, 409)
        self.assertEqual(revoked.json()["error"]["code"], "TICKET_REVOKED")
        self.assertEqual(revoked.json()["error"]["details"]["result"], "REVOKED")
        self.assertEqual(revoked.json()["error"]["details"]["ticket"]["full_name"], revoked_user.full_name)

        # Ineligible account (inactive) is refused even with a valid ticket credential.
        ineligible, ineligible_reg = self.make_approved(
            "ineligible@example.ac.tz", "ineligible", "REG/INL"
        )
        ineligible.account_status = User.AccountStatus.SUSPENDED
        ineligible.save(update_fields=["account_status"])
        ineligible_ticket = services.issue_ticket_for_registration(ineligible_reg)
        ineligible_token = services.ticket_payload(ineligible_ticket, reveal_token=True)["token"]
        refused = self.api_post(operator_client, "/api/v1/checkin/", {"token": ineligible_token})
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.json()["error"]["code"], "TICKET_INELIGIBLE")
        self.assertEqual(refused.json()["error"]["details"]["result"], "INELIGIBLE")
        self.assertEqual(refused.json()["error"]["details"]["reason"], "ACCOUNT_INACTIVE")
        self.assertEqual(CheckIn.objects.filter(ticket=ineligible_ticket).count(), 0)

        # Approved registration cancelled later also becomes ineligible.
        cancelled_user, cancelled_reg = self.make_approved("cancelled@example.ac.tz", "cancelled", "REG/CAN")
        cancelled_ticket = services.issue_ticket_for_registration(cancelled_reg)
        cancelled_token = self.participant_client(cancelled_user).get("/api/v1/tickets/").json()["results"][0]["token"]
        cancelled_reg.status = RegistrationStatus.CANCELLED
        cancelled_reg.save(update_fields=["status"])
        cancelled = self.api_post(operator_client, "/api/v1/checkin/", {"token": cancelled_token})
        self.assertEqual(cancelled.status_code, 409)
        self.assertEqual(cancelled.json()["error"]["code"], "TICKET_INELIGIBLE")
        self.assertEqual(cancelled.json()["error"]["details"]["reason"], "REGISTRATION_NOT_APPROVED")

        # Manual fallback by ticket id is still available only to authorised operators.
        manual_user, manual_reg = self.make_approved("manual@example.ac.tz", "manualentry", "REG/MAN")
        manual_ticket = services.issue_ticket_for_registration(manual_reg)
        lookup = operator_client.get("/api/v1/checkin/lookup/?query=manualentry")
        self.assertEqual(lookup.status_code, 200)
        found = lookup.json()["results"][0]
        self.assertEqual(found["id"], manual_ticket.pk)
        self.assertEqual(found["full_name"], manual_user.full_name)
        manual = self.api_post(operator_client, "/api/v1/checkin/", {"ticket_id": manual_ticket.pk, "method": "MANUAL"})
        self.assertEqual(manual.status_code, 200, manual.content)
        self.assertEqual(manual.json()["result"], "VALID")
        self.assertEqual(CheckIn.objects.get(ticket=manual_ticket).method, "MANUAL")


    @override_settings(DEVELOPMENT_MODE=False, DJANGO_SECURE_COOKIES=False)
    def test_registered_competitor_can_access_ticket_without_admin_approval(self):
        user = self.make_participant(
            "pendingticket@example.ac.tz",
            category="COMPETITOR",
            university=self.kiut,
            registration_number="REG/PEND",
            email_verified=False,
        )
        user.username = "pendingticket"
        user.full_name = "Pending Ticket"
        user.save(update_fields=["username", "full_name"])
        registration = Registration.objects.create(
            event=self.event,
            user=user,
            university=self.kiut,
            audience="COMPETITOR",
            status=RegistrationStatus.UNDER_REVIEW,
            registration_number="REG/PEND",
            registration_number_normalized="REG/PEND",
        )
        client = self.participant_client(user)
        response = client.get("/api/v1/tickets/")
        self.assertEqual(response.status_code, 200, response.content)
        body = response.json()
        self.assertTrue(body["eligibility"]["ticket_eligible"])
        self.assertEqual(body["message"], "")
        self.assertEqual(len(body["results"]), 1)
        item = body["results"][0]
        self.assertEqual(item["registration_number" if "registration_number" in item else "reference"], f"TKT-{item['id']:06d}")
        self.assertTrue(item["token"])
        self.assertIn("<svg", item["qr_svg"])
        self.assertEqual(Ticket.objects.filter(registration=registration, status=Ticket.Status.ACTIVE).count(), 1)

        # Ownership stays enforced for other participants.
        other, _ = self.make_approved("otherpending@example.ac.tz", "otherpending", "REG/OTH")
        other_client = self.participant_client(other)
        self.assertEqual(other_client.get(f"/api/v1/tickets/{item['id']}/").status_code, 404)

        # Physical check-in keeps its separate approval gate.
        operator = self.make_admin("pendingcheckin@example.ac.tz", role=RoleName.VENUE_CHECKIN_OPERATOR)
        operator_client = self.admin_client(operator)
        refused = self.api_post(operator_client, "/api/v1/checkin/", {"token": item["token"]})
        self.assertEqual(refused.status_code, 409, refused.content)
        self.assertEqual(refused.json()["error"]["details"]["reason"], "REGISTRATION_NOT_APPROVED")


class AdminTicketManagementTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.other = self.make_university("UDSM", "University of Dar es Salaam")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="ticket-admin-event")
        self.event.starts_at = timezone.now() - timedelta(hours=1)
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.allocate(self.event, self.other, competitor_limit=20, guest_limit=20)
        self.operator = self.make_admin("ticketoperator@example.ac.tz", role=RoleName.TICKET_CHECKIN_OPERATOR)
        self.client_operator = self.admin_client(self.operator)

    def make_ticket(self, email, username, reg_no, *, audience="COMPETITOR", university=None):
        university = university or self.kiut
        user = self.make_participant(
            email,
            category=audience,
            university=university,
            registration_number=reg_no,
        )
        user.username = username
        user.full_name = f"{username.title()} Participant"
        user.save(update_fields=["username", "full_name"])
        registration = Registration.objects.create(
            event=self.event,
            user=user,
            university=university,
            audience=audience,
            status=RegistrationStatus.APPROVED,
            registration_number=reg_no,
            registration_number_normalized=reg_no,
        )
        ticket = services.issue_ticket_for_registration(registration)
        token = services.ticket_payload(ticket, reveal_token=True)["token"]
        return user, registration, ticket, token

    def test_stats_qr_result_and_registry_filters(self):
        challenger, _, comp_ticket, comp_token = self.make_ticket(
            "alpha@example.ac.tz", "alpha", "REG/ALP", audience="COMPETITOR"
        )
        guest, _, guest_ticket, guest_token = self.make_ticket(
            "guestuser@example.ac.tz", "guestuser", "REG/GST", audience="GUEST", university=self.other
        )

        stats = self.client_operator.get("/api/v1/admin/tickets/stats/")
        self.assertEqual(stats.status_code, 200, stats.content)
        self.assertEqual(
            stats.json(),
            {"issued": 2, "verified": 0, "unverified": 2, "remaining": 2, "revoked": 0, "invalid_attempts": 0},
        )

        # Valid verification returns participant details, QR code and operator identity.
        verified = self.api_post(self.client_operator, "/api/v1/checkin/", {"token": comp_token})
        self.assertEqual(verified.status_code, 200, verified.content)
        result = verified.json()["ticket"]
        self.assertEqual(result["participant_type"], "Challenger")
        self.assertIn("<svg", result["qr_svg"])
        self.assertEqual(result["check_in"]["operator_name"], self.operator.full_name or self.operator.username)
        self.assertEqual(result["check_in_status"], "Checked in")

        # Duplicate verification is refused and keeps the original check-in record.
        replay = self.api_post(self.client_operator, "/api/v1/checkin/", {"token": comp_token})
        self.assertEqual(replay.status_code, 409)
        details = replay.json()["error"]["details"]
        self.assertEqual(details["result"], "ALREADY_CHECKED_IN")
        self.assertIn("<svg", details["ticket"]["qr_svg"])
        self.assertTrue(details["ticket"]["check_in"]["checked_in_at"])
        self.assertEqual(CheckIn.objects.filter(ticket=comp_ticket).count(), 1)

        # Invalid credential is recorded as a rejected attempt.
        invalid = self.api_post(self.client_operator, "/api/v1/checkin/", {"token": "bad-code"})
        self.assertEqual(invalid.status_code, 400)

        stats = self.client_operator.get("/api/v1/admin/tickets/stats/").json()
        self.assertEqual(stats["verified"], 1)
        self.assertEqual(stats["unverified"], 1)
        self.assertEqual(stats["remaining"], 1)
        # Both the duplicate check-in refusal and the invalid credential are recorded attempts.
        self.assertEqual(stats["invalid_attempts"], 2)

        # Manual lookup resolves a raw QR identifier as well as ticket references.
        lookup_token = self.client_operator.get("/api/v1/checkin/lookup/", {"query": guest_token})
        self.assertEqual(lookup_token.status_code, 200, lookup_token.content)
        found = lookup_token.json()["results"][0]
        self.assertEqual(found["id"], guest_ticket.pk)
        self.assertEqual(found["participant_type"], "Guest")
        self.assertIn("<svg", found["qr_svg"])
        lookup_ref = self.client_operator.get("/api/v1/checkin/lookup/", {"query": f"TKT-{guest_ticket.pk:06d}"})
        self.assertEqual(lookup_ref.json()["results"][0]["id"], guest_ticket.pk)
        manual = self.api_post(
            self.client_operator, "/api/v1/checkin/", {"ticket_id": guest_ticket.pk, "method": "MANUAL"}
        )
        self.assertEqual(manual.status_code, 200, manual.content)
        self.assertEqual(manual.json()["ticket"]["participant_type"], "Guest")

        stats = self.client_operator.get("/api/v1/admin/tickets/stats/").json()
        self.assertEqual(stats["verified"], 2)
        self.assertEqual(stats["remaining"], 0)

        # Registry is server-side paginated and filterable.
        registry = self.client_operator.get("/api/v1/admin/checkins/", {"state": "active"})
        self.assertEqual(registry.status_code, 200, registry.content)
        data = registry.json()
        self.assertEqual(data["count"], 2)
        self.assertEqual(data["pages"], 1)
        self.assertEqual(len(data["results"]), 2)
        self.assertIsNone(data["results"][0]["qr_svg"])
        self.assertTrue(data["results"][0]["operator_name"])
        self.assertTrue(data["results"][0]["participant_type"] in ("Challenger", "Guest"))

        by_guest = self.client_operator.get("/api/v1/admin/checkins/", {"audience": "GUEST"}).json()
        self.assertEqual(by_guest["count"], 1)
        self.assertEqual(by_guest["results"][0]["username"], "guestuser")
        by_uni = self.client_operator.get("/api/v1/admin/checkins/", {"university": self.other.pk}).json()
        self.assertEqual(by_uni["count"], 1)
        self.assertEqual(by_uni["results"][0]["username"], "guestuser")
        by_name = self.client_operator.get("/api/v1/admin/checkins/", {"q": "Alpha"}).json()
        self.assertEqual(by_name["count"], 1)
        self.assertEqual(by_name["results"][0]["username"], "alpha")
        by_date = self.client_operator.get(
            "/api/v1/admin/checkins/", {"date_from": timezone.localdate().isoformat(), "date_to": timezone.localdate().isoformat()}
        ).json()
        self.assertEqual(by_date["count"], 2)
        paged = self.client_operator.get("/api/v1/admin/checkins/", {"page_size": 1, "page": 2}).json()
        self.assertEqual(paged["pages"], 2)
        self.assertEqual(len(paged["results"]), 1)
        self.assertEqual(paged["page"], 2)

        # Individual verification record includes QR and the operator.
        record_id = data["results"][0]["id"]
        detail = self.client_operator.get(f"/api/v1/admin/checkins/{record_id}/")
        self.assertEqual(detail.status_code, 200, detail.content)
        record = detail.json()
        self.assertIn("<svg", record["qr_svg"])
        self.assertTrue(record["operator_name"])
        self.assertEqual(record["ticket_reference"], data["results"][0]["ticket_reference"])

    def test_ticket_management_permissions(self):
        user, _, ticket, token = self.make_ticket("perm@example.ac.tz", "perm", "REG/PRM")

        # Participants cannot use any ticket management or verification endpoint.
        participant = self.participant_client(user)
        self.assertEqual(self.api_post(participant, "/api/v1/checkin/", {"token": token}).status_code, 403)
        self.assertEqual(participant.get("/api/v1/admin/tickets/stats/").status_code, 403)
        self.assertEqual(participant.get("/api/v1/admin/checkins/").status_code, 403)

        # Administrators without ticket or check-in permissions are refused.
        manager = self.make_admin("challengemanager@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        manager_client = self.admin_client(manager)
        self.assertEqual(self.api_post(manager_client, "/api/v1/checkin/", {"token": token}).status_code, 403)
        self.assertEqual(manager_client.get("/api/v1/admin/tickets/stats/").status_code, 403)
        self.assertEqual(manager_client.get("/api/v1/admin/checkins/").status_code, 403)

        # A check-in operator can verify and read the registry, but cannot reissue tickets.
        venue = self.make_admin("venueonly@example.ac.tz", role=RoleName.VENUE_CHECKIN_OPERATOR)
        venue_client = self.admin_client(venue)
        self.assertEqual(venue_client.get("/api/v1/admin/tickets/stats/").status_code, 200)
        self.assertEqual(venue_client.get("/api/v1/admin/checkins/").status_code, 200)
        self.assertEqual(self.api_post(venue_client, "/api/v1/checkin/", {"token": token}).status_code, 200)
        self.assertEqual(
            self.api_post(venue_client, "/api/v1/admin/tickets/reissue/", {"registration_id": ticket.registration_id}).status_code,
            403,
        )
        self.assertFalse(ticket.user.is_administrator)
        self.assertEqual(CheckIn.objects.filter(ticket=ticket).count(), 1)
