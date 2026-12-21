from datetime import timedelta

from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.roles import RoleName
from apps.audit.models import AuditLog
from apps.certificates.models import Certificate
from apps.challenges.models import Challenge
from apps.challenges.services import hash_flag, normalize_flag
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.submissions.models import Solve
from apps.submissions.services import submit_flag
from apps.tickets import services as ticket_services
from apps.tickets.models import Ticket

P = Certificate.CertificateType.COMPETITOR_PARTICIPATION
W = Certificate.CertificateType.WINNER
G = Certificate.CertificateType.GUEST_ATTENDANCE


class CertificateTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.ACTIVE, slug="certificate-event")
        self.event.name = "KIUT Cyber CTF 2026"
        self.event.starts_at = timezone.now() - timedelta(hours=6)
        self.event.ends_at = timezone.now() - timedelta(hours=1)
        self.event.save()
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.challenge = Challenge.objects.create(
            event=self.event,
            title="Certificate Challenge",
            slug="certificate-challenge",
            description="Solve the sample challenge.",
            category="Web",
            difficulty="EASY",
            points_mode="FIXED",
            fixed_points=100,
            state=Challenge.State.PUBLISHED,
        )
        self.challenge.flag_hash = hash_flag(normalize_flag("flag{certificate_test}"))
        self.challenge.save(update_fields=["flag_hash"])

        self.first, self.first_reg = self.make_approved(
            "certfirst@example.ac.tz", "certfirst", "REG/CER1", "First Position Participant"
        )
        self.second, self.second_reg = self.make_approved(
            "certsecond@example.ac.tz", "certsecond", "REG/CER2", "Second Position Participant"
        )
        self.third, self.third_reg = self.make_approved(
            "certthird@example.ac.tz", "certthird", "REG/CER3", "Third Position Participant"
        )
        self.fourth, self.fourth_reg = self.make_approved(
            "certfourth@example.ac.tz", "certfourth", "REG/CER4", "Fourth Place Competitor"
        )
        self.inactive, self.inactive_reg = self.make_approved(
            "certinactive@example.ac.tz", "certinactive", "REG/CER5", "Registered Non Participant"
        )
        self.guest, self.guest_reg = self.make_approved(
            "certguest@example.ac.tz", "certguest", "", "Guest Participant", audience=Registration.Audience.GUEST
        )
        # Solve in order: the ranking rule orders tied scores by earliest final score.
        for user in (self.first, self.second, self.third, self.fourth):
            result = submit_flag(user, challenge_id=self.challenge.pk, flag="flag{certificate_test}")
            self.assertTrue(result["correct"], result)

    def make_approved(self, email, username, reg_no, full_name, *, audience=Registration.Audience.COMPETITOR):
        user = self.make_participant(
            email,
            category=audience,
            university=self.kiut,
            registration_number=reg_no,
            role=None,
        )
        user.username = username
        user.full_name = full_name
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

    def complete_event(self, *, publish: bool = True):
        self.event.state = Event.State.COMPLETED
        self.event.completed_at = timezone.now()
        if publish:
            self.event.results_published_at = timezone.now()
        self.event.save(update_fields=["state", "completed_at", "results_published_at"])

    def attend_guest(self):
        guest_ticket = ticket_services.issue_ticket_for_registration(self.guest_reg)
        operator = self.make_admin("certscanner@example.ac.tz", role=RoleName.VENUE_CHECKIN_OPERATOR)
        operator_client = self.admin_client(operator)
        token = ticket_services.ticket_payload(guest_ticket, reveal_token=True)["token"]
        response = self.api_post(operator_client, "/api/v1/checkin/", {"token": token})
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Ticket.objects.filter(user=self.guest).count(), 1)

    def test_official_certificates_unavailable_before_completion_results_and_eligibility(self):
        client = self.participant_client(self.first)
        early = client.get("/api/v1/certificates/")
        self.assertEqual(early.status_code, 200, early.content)
        official = early.json()["official"]
        self.assertFalse(official["available"])
        self.assertEqual(official["certificates"], [])
        self.assertIn("after the competition is completed", official["reason"])
        self.assertEqual(Certificate.objects.count(), 0)
        self.assertEqual(client.get("/api/v1/certificates/1/").status_code, 404)
        self.assertEqual(APIClient().get("/api/v1/certificates/").status_code, 401)

        # Completed event without authorization of final results: no winner or participation certificates.
        self.complete_event(publish=False)
        pending = client.get("/api/v1/certificates/").json()["official"]
        self.assertFalse(pending["available"])
        self.assertEqual(pending["certificates"], [])
        self.assertIn("final results are authorized", pending["reason"])
        self.assertEqual(Certificate.objects.count(), 0)

        self.complete_event(publish=True)
        self.assertEqual(Certificate.objects.count(), 0)

        # Guest attendance certificate requires confirmed venue attendance.
        guest_state = self.participant_client(self.guest).get("/api/v1/certificates/").json()["official"]
        self.assertFalse(guest_state["available"])
        self.assertEqual(guest_state["certificates"], [])
        self.assertIn("confirmed venue attendance", guest_state["reason"])

        # A competitor who registered but did not participate is not eligible.
        inactive_state = self.participant_client(self.inactive).get("/api/v1/certificates/").json()["official"]
        self.assertFalse(inactive_state["available"])
        self.assertEqual(inactive_state["certificates"], [])
        self.assertIn("verified participation", inactive_state["reason"])
        self.assertEqual(Certificate.objects.count(), 0)

    def test_non_winning_competitor_gets_one_participation_certificate_and_guest_gets_one_attendance(self):
        self.complete_event()
        client = self.participant_client(self.fourth)
        first = client.get("/api/v1/certificates/")
        self.assertEqual(first.status_code, 200, first.content)
        official = first.json()["official"]
        self.assertTrue(official["available"], official)
        self.assertEqual(len(official["certificates"]), 1)
        cert = official["certificates"][0]
        self.assertEqual(cert["mode"], "OFFICIAL")
        self.assertEqual(cert["certificate_type"], P)
        self.assertEqual(cert["title"], "Competitor Participation Certificate")
        self.assertEqual(cert["category"], "COMPETITOR")
        self.assertEqual(cert["category_label"], "Competitor")
        self.assertIsNone(cert["position"])
        self.assertIsNone(cert["position_label"])
        self.assertEqual(cert["participant_name"], "Fourth Place Competitor")
        self.assertEqual(cert["university"], self.kiut.name)
        self.assertEqual(cert["university_short_name"], "KIUT")
        self.assertEqual(cert["event_name"], "KIUT Cyber CTF 2026")
        self.assertIn("Competitor", cert["wording"])
        self.assertIn("2026", cert["event_date"])
        self.assertEqual(cert["designations"], ["Authorised Signatory", "Event Coordinator"])
        dumped = str(cert).lower()
        self.assertNotIn("winner", dumped)
        self.assertNotIn("1st position", dumped)
        self.assertEqual(Certificate.objects.filter(user=self.fourth).count(), 1)
        self.assertTrue(
            AuditLog.objects.filter(
                action_code="certificate.issued",
                target_id=str(cert["id"]),
                after_state__certificate_type=P,
            ).exists()
        )

        # Repeated requests return the same certificate without duplicates.
        second = client.get("/api/v1/certificates/").json()["official"]
        self.assertEqual(len(second["certificates"]), 1)
        self.assertEqual(second["certificates"][0]["id"], cert["id"])
        self.assertEqual(second["certificates"][0]["reference"], cert["reference"])
        self.assertEqual(Certificate.objects.filter(user=self.fourth).count(), 1)

        # Guest attendance requires confirmed check-in and never issues competitor/winner types.
        self.attend_guest()
        guest_client = self.participant_client(self.guest)
        guest_state = guest_client.get("/api/v1/certificates/").json()["official"]
        self.assertTrue(guest_state["available"], guest_state)
        self.assertEqual(len(guest_state["certificates"]), 1)
        guest_cert = guest_state["certificates"][0]
        self.assertEqual(guest_cert["certificate_type"], G)
        self.assertEqual(guest_cert["title"], "Guest Attendance Certificate")
        self.assertEqual(guest_cert["category"], "GUEST")
        self.assertEqual(guest_cert["category_label"], "Guest / Attendee")
        self.assertIsNone(guest_cert["position"])
        self.assertIn("Guest", guest_cert["wording"])
        self.assertEqual(guest_cert["participant_name"], "Guest Participant")
        self.assertNotIn("Competitor", guest_cert["wording"])
        self.assertNotIn("winner", str(guest_cert).lower())
        self.assertEqual(
            list(Certificate.objects.filter(user=self.guest).values_list("certificate_type", flat=True)),
            [G],
        )

        # A participant can access only their own issued certificate.
        own = client.get(f"/api/v1/certificates/{cert['id']}/")
        self.assertEqual(own.status_code, 200)
        self.assertEqual(own.json()["reference"], cert["reference"])
        self.assertEqual(guest_client.get(f"/api/v1/certificates/{cert['id']}/").status_code, 404)
        self.assertEqual(client.get(f"/api/v1/certificates/{guest_cert['id']}/").status_code, 404)

        # A later profile edit does not change an already issued certificate snapshot.
        self.fourth.full_name = "Edited Later Name"
        self.fourth.save(update_fields=["full_name"])
        after_edit = client.get(f"/api/v1/certificates/{cert['id']}/").json()
        self.assertEqual(after_edit["participant_name"], "Fourth Place Competitor")

    def test_top_three_get_participation_and_winner_certificates_with_verified_position(self):
        self.complete_event()
        expected = (
            (self.first, 1, "1st Position"),
            (self.second, 2, "2nd Position"),
            (self.third, 3, "3rd Position"),
        )
        issued_ids = []
        for user, position, label in expected:
            client = self.participant_client(user)
            official = client.get("/api/v1/certificates/").json()["official"]
            self.assertTrue(official["available"], official)
            certificates = official["certificates"]
            self.assertEqual(len(certificates), 2, certificates)
            self.assertEqual([item["certificate_type"] for item in certificates], [P, W])
            participation, winner = certificates
            self.assertEqual(participation["title"], "Competitor Participation Certificate")
            self.assertIsNone(participation["position"])
            self.assertEqual(winner["title"], "Winner Certificate")
            self.assertEqual(winner["category"], "COMPETITOR")
            self.assertEqual(winner["position"], position)
            self.assertEqual(winner["position_label"], label)
            self.assertEqual(winner["category_label"], label)
            self.assertIn(label, winner["wording"])
            self.assertIn("Capture the Flag", winner["wording"])
            self.assertIn(label, winner["title"] + " " + winner["wording"])
            self.assertNotEqual(winner["reference"], participation["reference"])
            self.assertNotEqual(winner["id"], participation["id"])
            self.assertEqual(Certificate.objects.filter(user=user).count(), 2)
            issued_ids.append((user, client, winner["id"], participation["id"], winner["reference"]))

            # Winner ID / position is backend data; repeated requests do not duplicate.
            again = client.get("/api/v1/certificates/").json()["official"]["certificates"]
            self.assertEqual(len(again), 2)
            self.assertEqual(
                [item["reference"] for item in again],
                [participation["reference"], winner["reference"]],
            )
            self.assertEqual(Certificate.objects.filter(user=user).count(), 2)

        # Both certificates are accessible to their owner, and never to another participant.
        user, client, winner_id, participation_id, winner_ref = issued_ids[0]
        self.assertEqual(client.get(f"/api/v1/certificates/{winner_id}/").json()["reference"], winner_ref)
        self.assertEqual(client.get(f"/api/v1/certificates/{participation_id}/").status_code, 200)
        other_client = issued_ids[1][1]
        self.assertEqual(other_client.get(f"/api/v1/certificates/{winner_id}/").status_code, 404)
        self.assertEqual(other_client.get(f"/api/v1/certificates/{participation_id}/").status_code, 404)

        # The fourth-place competitor gets participation only, never a winner certificate.
        fourth_official = self.participant_client(self.fourth).get("/api/v1/certificates/").json()["official"]
        self.assertEqual([item["certificate_type"] for item in fourth_official["certificates"]], [P])
        self.assertEqual(Certificate.objects.filter(user=self.fourth, certificate_type=W).count(), 0)

    def test_guest_with_rogue_solve_record_still_receives_only_guest_attendance(self):
        self.complete_event()
        self.attend_guest()
        # Simulate a stray solve row for the guest account; the backend must still use the guest path.
        Solve.objects.create(
            event=self.event,
            challenge=self.challenge,
            user=self.guest,
            registration=self.guest_reg,
            awarded_points=0,
            scoring_mode="FIXED",
        )
        guest_client = self.participant_client(self.guest)
        official = guest_client.get("/api/v1/certificates/").json()["official"]
        self.assertEqual([item["certificate_type"] for item in official["certificates"]], [G])
        self.assertEqual(Certificate.objects.filter(user=self.guest).count(), 1)
        self.assertFalse(Certificate.objects.filter(user=self.guest, certificate_type=W).exists())
        self.assertFalse(Certificate.objects.filter(user=self.guest, certificate_type=P).exists())
