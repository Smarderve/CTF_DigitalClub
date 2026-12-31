from datetime import timedelta
from io import BytesIO

from django.utils import timezone
from pypdf import PdfReader
from rest_framework.test import APIClient, APITestCase

from apps.accounts.roles import RoleName
from apps.audit.models import AuditLog
from apps.certificates.models import Certificate
from apps.challenges.categories import category_reference_for_event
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
            category=category_reference_for_event(self.event, "Web", create=True),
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
        self.assertEqual(cert["title"], "Certificate of Participation")
        self.assertEqual(cert["certificate_type_label"], "Certificate of Participation")
        self.assertEqual(cert["category"], "COMPETITOR")
        self.assertEqual(cert["category_label"], "Competitor")
        self.assertIsNone(cert["position"])
        self.assertIsNone(cert["position_label"])
        self.assertEqual(cert["participant_name"], "Fourth Place Competitor")
        self.assertEqual(cert["university"], self.kiut.name)
        self.assertEqual(cert["university_short_name"], "KIUT")
        self.assertEqual(cert["event_name"], "KIUT Cyber CTF 2026")
        self.assertIn("In recognition of participation in KIUT Cyber CTF 2026", cert["wording"])
        self.assertIn("inter-university cybersecurity competition organized by KIUT Digital Club", cert["wording"])
        self.assertIn("technical problem-solving and collaboration", cert["wording"])
        self.assertIn("2026", cert["event_date"])
        self.assertEqual(cert["designations"], ["Authorised Signatory", "Event Coordinator"])
        self.assertEqual(
            cert["signatories"],
            [
                {"name": "", "role": "Authorised Signatory"},
                {"name": "", "role": "Event Coordinator"},
            ],
        )
        self.assertTrue(cert["verification_url"].endswith(f"/verify/certificate/{cert['reference']}"))
        self.assertEqual(cert["pdf_url"], f"/api/v1/certificates/{cert['id']}/pdf/")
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
        self.assertEqual(guest_cert["title"], "Certificate of Appreciation")
        self.assertEqual(guest_cert["certificate_type_label"], "Certificate of Appreciation")
        self.assertEqual(guest_cert["category"], "GUEST")
        self.assertEqual(guest_cert["category_label"], "Guest Attendee")
        self.assertIsNone(guest_cert["position"])
        self.assertIn("presence as a guest at KIUT Cyber CTF 2026", guest_cert["wording"])
        self.assertIn("promoting cybersecurity awareness, collaboration and technological innovation", guest_cert["wording"])
        self.assertEqual(guest_cert["participant_name"], "Guest Participant")
        self.assertNotIn("Competitor", guest_cert["wording"])
        self.assertNotIn("participation", guest_cert["wording"].lower())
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
            (self.first, 1, "First Place"),
            (self.second, 2, "Second Place"),
            (self.third, 3, "Third Place"),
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
            self.assertEqual(participation["title"], "Certificate of Participation")
            self.assertIsNone(participation["position"])
            self.assertEqual(winner["title"], "Certificate of Achievement")
            self.assertEqual(winner["certificate_type_label"], "Certificate of Achievement")
            self.assertEqual(winner["category"], "COMPETITOR")
            self.assertEqual(winner["position"], position)
            self.assertEqual(winner["position_label"], label)
            self.assertEqual(winner["category_label"], label)
            self.assertIn(f"For achieving {label.upper()} in KIUT Cyber CTF 2026", winner["wording"])
            self.assertIn("technical performance, cybersecurity knowledge and problem-solving excellence", winner["wording"])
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

    def test_configured_event_signatories_are_snapshotted_without_fabrication(self):
        administrator = self.make_admin("certsignatory@example.ac.tz")
        administrator.full_name = "Dr. Asha Mwinyi"
        administrator.save(update_fields=["full_name"])
        self.event.responsible_administrator = administrator
        self.event.leadership_contact_name = "Eng. Baraka Juma"
        self.event.save(update_fields=["responsible_administrator", "leadership_contact_name"])
        self.complete_event()
        client = self.participant_client(self.fourth)
        cert = client.get("/api/v1/certificates/").json()["official"]["certificates"][0]
        self.assertEqual(
            cert["signatories"],
            [
                {"name": "Dr. Asha Mwinyi", "role": "Responsible Administrator"},
                {"name": "Eng. Baraka Juma", "role": "Event Coordinator"},
            ],
        )
        self.assertEqual(cert["designations"], ["Responsible Administrator", "Event Coordinator"])
        # Changing the event configuration later must not alter the issued certificate snapshot.
        self.event.leadership_contact_name = "Later Changed Contact"
        self.event.save(update_fields=["leadership_contact_name"])
        after = client.get(f"/api/v1/certificates/{cert['id']}/").json()
        self.assertEqual(after["signatories"][1]["name"], "Eng. Baraka Juma")

    def assert_certificate_pdf(self, content, *, title, name, reference, verification_url, wording_part, position_text=None):
        self.assertTrue(content.startswith(b"%PDF-"), content[:20])
        reader = PdfReader(BytesIO(content))
        self.assertEqual(len(reader.pages), 1)
        page = reader.pages[0]
        self.assertAlmostEqual(float(page.mediabox.width), 841.89, places=1)
        self.assertAlmostEqual(float(page.mediabox.height), 595.28, places=1)
        self.assertGreater(float(page.mediabox.width), float(page.mediabox.height))
        self.assertEqual(len(page.images), 1, "The official combined logo image must be embedded once.")
        text = page.extract_text()
        self.assertIn(title, text)
        self.assertIn(name, text)
        self.assertIn(reference, text)
        self.assertIn(verification_url, text)
        self.assertIn(wording_part, text)
        self.assertNotIn("Capture the Flag", text)
        if position_text:
            self.assertIn(position_text, text)

    def test_pdf_export_and_public_verification_for_all_types_and_positions(self):
        with self.settings(CERTIFICATE_PUBLIC_BASE_URL="https://verify.example.ac.tz"):
            self.complete_event()
            self.attend_guest()
            anonymous = APIClient()

            expected = [
                (self.fourth, "Certificate of Participation", "In recognition of participation"),
                (self.guest, "Certificate of Appreciation", "presence as a guest"),
            ]
            for user, title, wording_part in expected:
                user_client = self.participant_client(user)
                certs = user_client.get("/api/v1/certificates/").json()["official"]["certificates"]
                self.assertEqual(len(certs), 1)
                cert = certs[0]
                pdf_response = user_client.get(f"/api/v1/certificates/{cert['id']}/pdf/")
                self.assertEqual(pdf_response.status_code, 200, pdf_response.content[:200])
                self.assertEqual(pdf_response["Content-Type"], "application/pdf")
                self.assertIn("inline;", pdf_response["Content-Disposition"])
                verification_url = f"https://verify.example.ac.tz/verify/certificate/{cert['reference']}"
                self.assertEqual(cert["verification_url"], verification_url)
                self.assert_certificate_pdf(
                    pdf_response.content,
                    title=title,
                    name=cert["participant_name"],
                    reference=cert["reference"],
                    verification_url=verification_url,
                    wording_part=wording_part,
                )
                download_response = user_client.get(f"/api/v1/certificates/{cert['id']}/pdf/?download=1")
                self.assertEqual(download_response.status_code, 200)
                self.assertIn("attachment;", download_response["Content-Disposition"])
                self.assertIn(cert["reference"], download_response["Content-Disposition"])
                public = anonymous.get(f"/api/v1/certificates/verify/{cert['reference']}/")
                self.assertEqual(public.status_code, 200, public.content)
                public_data = public.json()
                self.assertTrue(public_data["valid"])
                self.assertFalse(public_data["sample"])
                self.assertEqual(public_data["certificate_type"], cert["certificate_type"])
                self.assertEqual(public_data["title"], title)
                self.assertEqual(public_data["participant_name"], cert["participant_name"])
                self.assertEqual(public_data["event_name"], "KIUT Cyber CTF 2026")
                self.assertEqual(public_data["event_date"], cert["event_date"])
                self.assertEqual(public_data["verification_url"], verification_url)
                self.assertIsNone(public_data["position"])

                # Owner-only access to the PDF.
                if user.pk != self.guest.pk:
                    self.assertEqual(self.participant_client(self.guest).get(f"/api/v1/certificates/{cert['id']}/pdf/").status_code, 404)
                self.assertEqual(anonymous.get(f"/api/v1/certificates/{cert['id']}/pdf/").status_code, 401)

            winners = (
                (self.first, 1, "First Place"),
                (self.second, 2, "Second Place"),
                (self.third, 3, "Third Place"),
            )
            for user, position, label in winners:
                user_client = self.participant_client(user)
                certs = user_client.get("/api/v1/certificates/").json()["official"]["certificates"]
                self.assertEqual([item["certificate_type"] for item in certs], [P, W])
                winner = certs[1]
                self.assertEqual(winner["title"], "Certificate of Achievement")
                self.assertEqual(winner["position"], position)
                self.assertEqual(winner["position_label"], label)
                self.assertEqual(winner["signatories"], certs[0]["signatories"])
                pdf_response = user_client.get(f"/api/v1/certificates/{winner['id']}/pdf/")
                self.assertEqual(pdf_response.status_code, 200)
                verification_url = f"https://verify.example.ac.tz/verify/certificate/{winner['reference']}"
                self.assert_certificate_pdf(
                    pdf_response.content,
                    title="Certificate of Achievement",
                    name=winner["participant_name"],
                    reference=winner["reference"],
                    verification_url=verification_url,
                    wording_part=f"For achieving {label.upper()} in KIUT Cyber CTF 2026",
                    position_text=label.upper(),
                )
                public = anonymous.get(f"/api/v1/certificates/verify/{winner['reference']}/").json()
                self.assertTrue(public["valid"])
                self.assertEqual(public["certificate_type"], W)
                self.assertEqual(public["title"], "Certificate of Achievement")
                self.assertEqual(public["position"], position)
                self.assertEqual(public["position_label"], label)
                self.assertIn(f"achieving {label.upper()} in KIUT Cyber CTF 2026", public["wording"])
                # Winner receives two distinct certificates, each with its own PDF and QR reference.
                participation_pdf = user_client.get(f"/api/v1/certificates/{certs[0]['id']}/pdf/")
                self.assertEqual(participation_pdf.status_code, 200)
                self.assertNotEqual(certs[0]["reference"], winner["reference"])

            # Public sample PDFs work without authentication for every type and position.
            sample_cases = (
                ("COMPETITOR_PARTICIPATION", "Certificate of Participation", "In recognition of participation", None),
                ("GUEST_ATTENDANCE", "Certificate of Appreciation", "presence as a guest", None),
                ("WINNER", "Certificate of Achievement", "For achieving FIRST PLACE", "FIRST PLACE"),
            )
            for sample_type, title, wording_part, position_text in sample_cases:
                response = anonymous.get(f"/api/v1/certificates/sample/{sample_type}/pdf/")
                self.assertEqual(response.status_code, 200, response.content[:200])
                self.assertEqual(response["Content-Type"], "application/pdf")
                self.assertIn("inline;", response["Content-Disposition"])
                sample_reader = PdfReader(BytesIO(response.content))
                sample_page = sample_reader.pages[0]
                self.assertAlmostEqual(float(sample_page.mediabox.width), 841.89, places=1)
                self.assertAlmostEqual(float(sample_page.mediabox.height), 595.28, places=1)
                sample_text = sample_page.extract_text()
                self.assertIn("SAMPLE PREVIEW", sample_text)
                self.assertIn(title, sample_text)
                self.assertIn("SAMPLE-DEMO-0000", sample_text)
                self.assertIn("https://verify.example.ac.tz/verify/certificate/SAMPLE-DEMO-0000", sample_text)
                self.assertIn(wording_part, sample_text)
                if position_text:
                    self.assertIn(position_text, sample_text)
            self.assertEqual(anonymous.get("/api/v1/certificates/sample/WINNER/pdf/?position=2").status_code, 200)
            self.assertEqual(anonymous.get("/api/v1/certificates/sample/WINNER/pdf/?position=4").status_code, 400)
            self.assertEqual(anonymous.get("/api/v1/certificates/sample/UNKNOWN/pdf/").status_code, 404)
            sample_verification = anonymous.get("/api/v1/certificates/verify/SAMPLE-DEMO-0000/")
            self.assertEqual(sample_verification.status_code, 200)
            self.assertFalse(sample_verification.json()["valid"])
            self.assertTrue(sample_verification.json()["sample"])

    def test_public_verification_unknown_and_revoked_certificates(self):
        self.complete_event()
        client = self.participant_client(self.fourth)
        cert = client.get("/api/v1/certificates/").json()["official"]["certificates"][0]
        anonymous = APIClient()
        self.assertEqual(anonymous.get("/api/v1/certificates/verify/DOES-NOT-EXIST/").status_code, 404)
        valid = anonymous.get(f"/api/v1/certificates/verify/{cert['reference']}/").json()
        self.assertTrue(valid["valid"])

        Certificate.objects.filter(pk=cert["id"]).update(
            status=Certificate.Status.REVOKED, revoked_at=timezone.now()
        )
        revoked = anonymous.get(f"/api/v1/certificates/verify/{cert['reference']}/")
        self.assertEqual(revoked.status_code, 200)
        data = revoked.json()
        self.assertFalse(data["valid"])
        self.assertEqual(data["status"], Certificate.Status.REVOKED)
        self.assertEqual(data["participant_name"], "Fourth Place Competitor")
        self.assertIsNotNone(data["revoked_at"])
        self.assertEqual(client.get(f"/api/v1/certificates/{cert['id']}/pdf/").status_code, 404)
