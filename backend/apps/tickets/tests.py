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
