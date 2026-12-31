from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import PermissionGrant, User
from apps.accounts.roles import RoleName
from apps.audit.models import AuditLog
from apps.challenges.models import Challenge
from apps.events.models import Event
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin
from apps.scoring import services as scoring
from apps.scoring.models import ScoreLedger
from apps.submissions.models import Solve, Submission


class AdminChallengeManagementTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.event = self.make_event(state=Event.State.REGISTRATION_OPEN, slug="management-event")
        self.allocate(self.event, self.kiut, competitor_limit=30, guest_limit=30)
        self.manager = self.make_admin("manager@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        PermissionGrant.objects.create(user=self.manager, permission_code="challenge.flag", reason="test setup")
        self.manager.clear_permission_cache()
        self.admin = self.admin_client(self.manager)
        self.player = self.make_competitor("player@example.ac.tz", "player_one", RegistrationStatus.APPROVED)
        self.player_client = self.participant_client(self.player)

    def make_competitor(self, email, username, status=RegistrationStatus.UNDER_REVIEW, *, category="COMPETITOR", audience="COMPETITOR"):
        user = self.make_participant(
            email,
            category=category,
            university=self.kiut,
            registration_number="" if category == "GUEST" else f"REG/{username}",
        )
        user.username = username
        user.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=user,
            university=self.kiut,
            audience=audience,
            status=status,
            registration_number="" if category == "GUEST" else f"REG/{username}",
            registration_number_normalized="" if category == "GUEST" else f"REG/{username}",
        )
        return user

    def create_challenge(self, *, title="Access Warmup", flag="flag{access_test}", publish=True, state=None, category="Web"):
        payload = {
            "event_id": self.event.pk,
            "title": title,
            "description": "Published challenge description",
            "category": category,
            "difficulty": "EASY",
            "points_mode": "FIXED",
            "fixed_points": 100,
            "initial_points": 500,
            "minimum_points": 100,
            "decay_span": 10,
            "flag": flag,
            "state": state or ("PUBLISHED" if publish else "DRAFT"),
        }
        response = self.api_post(self.admin, "/api/v1/admin/challenges/", payload)
        self.assertEqual(response.status_code, 201, response.content)
        challenge_id = response.json()["id"]
        hint = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/hints/",
            {"order": 1, "title": "Access hint", "body": "Unlockable hint body", "released": True},
        )
        self.assertEqual(hint.status_code, 201, hint.content)
        upload = self.admin.post(
            f"/api/v1/admin/challenges/{challenge_id}/attachments/",
            {"file": SimpleUploadedFile("handout.txt", b"challenge material", content_type="text/plain")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )
        self.assertEqual(upload.status_code, 201, upload.content)
        return challenge_id, upload.json()["id"]

    def listing_ids(self, client):
        response = client.get(f"/api/v1/competition/challenges/?event={self.event.slug}")
        self.assertEqual(response.status_code, 200, response.content)
        return {item["id"] for item in response.json()["challenges"]}

    def start_and_solve(self, client, challenge_id, flag):
        started = self.api_post(client, f"/api/v1/competition/challenges/{challenge_id}/start/", {})
        self.assertEqual(started.status_code, 200, started.content)
        submitted = self.api_post(
            client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge_id, "flag": flag},
        )
        self.assertEqual(submitted.status_code, 200, submitted.content)
        self.assertTrue(submitted.json()["correct"])
        return submitted.json()

    def test_blocking_hides_challenge_and_preserves_records(self):
        challenge_id, attachment_id = self.create_challenge()
        detail = self.player_client.get(f"/api/v1/competition/challenges/{challenge_id}/")
        self.assertEqual(detail.status_code, 200, detail.content)

        self.start_and_solve(self.player_client, challenge_id, "flag{access_test}")
        solves_before = Solve.objects.filter(challenge_id=challenge_id).count()
        submissions_before = Submission.objects.filter(challenge_id=challenge_id).count()
        ledger_before = ScoreLedger.objects.filter(challenge_id=challenge_id).count()
        score_before = scoring.ledger_total(self.event.pk, self.player.pk)

        blocked = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/block/",
            {"reason": "broken_attachment"},
        )
        self.assertEqual(blocked.status_code, 200, blocked.content)
        body = blocked.json()
        self.assertEqual(body["state"], "BLOCKED")
        self.assertTrue(body["is_blocked"])
        self.assertEqual(body["block_reason"], "broken_attachment")
        self.assertEqual(body["blocked_from_state"], "PUBLISHED")
        self.assertEqual(body["blocked_by_username"], self.manager.username)

        # Blocking is idempotent and audited.
        again = self.api_post(self.admin, f"/api/v1/admin/challenges/{challenge_id}/block/", {})
        self.assertEqual(again.status_code, 200, again.content)
        audit_entry = AuditLog.objects.filter(action_code="challenge.blocked", target_id=str(challenge_id)).latest("id")
        self.assertEqual(audit_entry.actor_id, self.manager.pk)
        self.assertEqual(audit_entry.reason, "broken_attachment")
        self.assertEqual(audit_entry.after_state["state"], "BLOCKED")
        self.assertEqual(audit_entry.after_state["blocked_from_state"], "PUBLISHED")

        # Competitor-facing discovery and direct API access are denied.
        self.assertNotIn(challenge_id, self.listing_ids(self.player_client))
        self.assertEqual(self.player_client.get(f"/api/v1/competition/challenges/{challenge_id}/").status_code, 404)
        self.assertEqual(
            self.api_post(self.player_client, f"/api/v1/competition/challenges/{challenge_id}/start/", {}).status_code, 404
        )
        self.assertEqual(self.player_client.get(f"/api/v1/competition/challenges/{challenge_id}/hints/").status_code, 404)
        self.assertEqual(
            self.api_post(
                self.player_client,
                f"/api/v1/competition/challenges/{challenge_id}/hints/{body['hints'][0]['id']}/",
                {},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.player_client.get(f"/api/v1/competition/challenges/{challenge_id}/attachments/").status_code, 404
        )
        self.assertEqual(
            self.player_client.get(
                f"/api/v1/competition/challenges/{challenge_id}/attachments/{attachment_id}/"
            ).status_code,
            404,
        )
        blocked_submit = self.api_post(
            self.player_client,
            "/api/v1/competition/submissions/",
            {"challenge_id": challenge_id, "flag": "flag{access_test}"},
        )
        self.assertEqual(blocked_submit.status_code, 404, blocked_submit.content)
        from apps.submissions import services as submission_services

        with self.assertRaises(Exception) as context:
            submission_services.submit_flag(self.player, challenge_id=challenge_id, flag="flag{access_test}")
        self.assertEqual(getattr(context.exception, "code", ""), "CHALLENGE_NOT_AVAILABLE")

        # Another competitor also cannot see the blocked challenge.
        other = self.make_competitor("other@example.ac.tz", "other_player", RegistrationStatus.UNDER_REVIEW)
        other_client = self.participant_client(other)
        self.assertNotIn(challenge_id, self.listing_ids(other_client))

        # History and scores stay intact.
        self.assertEqual(Solve.objects.filter(challenge_id=challenge_id).count(), solves_before)
        self.assertEqual(Submission.objects.filter(challenge_id=challenge_id).count(), submissions_before)
        self.assertEqual(ScoreLedger.objects.filter(challenge_id=challenge_id).count(), ledger_before)
        self.assertEqual(scoring.ledger_total(self.event.pk, self.player.pk), score_before)
        self.assertTrue(Solve.objects.filter(challenge_id=challenge_id, user=self.player).exists())

        # Admin list can filter blocked challenges.
        listed = self.admin.get(f"/api/v1/admin/challenges/?state=BLOCKED&event={self.event.pk}")
        self.assertEqual(listed.status_code, 200, listed.content)
        self.assertEqual([row["id"] for row in listed.json()["results"]], [challenge_id])

    def test_unblock_restores_previous_publication_state(self):
        published_id, _ = self.create_challenge()
        self.api_post(self.admin, f"/api/v1/admin/challenges/{published_id}/block/", {"reason": "incorrect_flag"})
        unblocked = self.api_post(self.admin, f"/api/v1/admin/challenges/{published_id}/unblock/", {})
        self.assertEqual(unblocked.status_code, 200, unblocked.content)
        self.assertEqual(unblocked.json()["state"], "PUBLISHED")
        self.assertFalse(unblocked.json()["is_blocked"])
        self.assertEqual(unblocked.json()["block_reason"], "")
        self.assertIn(published_id, self.listing_ids(self.player_client))
        self.assertTrue(
            AuditLog.objects.filter(
                action_code="challenge.unblocked", target_id=str(published_id), actor=self.manager
            ).exists()
        )

        draft_id, _ = self.create_challenge(title="Secret Draft", flag="flag{draft}", publish=False)
        self.api_post(self.admin, f"/api/v1/admin/challenges/{draft_id}/block/", {"reason": "under_review"})
        restored = self.api_post(self.admin, f"/api/v1/admin/challenges/{draft_id}/unblock/", {})
        self.assertEqual(restored.status_code, 200, restored.content)
        self.assertEqual(restored.json()["state"], "DRAFT")
        self.assertNotIn(draft_id, self.listing_ids(self.player_client))

        not_blocked = self.api_post(self.admin, f"/api/v1/admin/challenges/{published_id}/unblock/", {})
        self.assertEqual(not_blocked.status_code, 409, not_blocked.content)

    def test_repair_updates_fields_in_place_and_is_audited(self):
        challenge_id, _ = self.create_challenge()
        self.start_and_solve(self.player_client, challenge_id, "flag{access_test}")

        repaired = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/repair/",
            {
                "title": "Corrected Warmup",
                "description": "Corrected challenge instructions",
                "category": "crypto",
                "difficulty": "HARD",
                "fixed_points": 250,
                "flag": "flag{corrected}",
                "reason": "Incorrect flag and typo in the description",
            },
        )
        self.assertEqual(repaired.status_code, 200, repaired.content)
        body = repaired.json()
        self.assertEqual(body["id"], challenge_id)
        self.assertEqual(body["title"], "Corrected Warmup")
        self.assertEqual(body["category_slug"], "crypto")
        self.assertEqual(body["difficulty"], "HARD")
        self.assertEqual(body["fixed_points"], 250)
        self.assertTrue(body["flag_configured"])

        entry = AuditLog.objects.filter(action_code="challenge.repaired", target_id=str(challenge_id)).latest("id")
        self.assertEqual(entry.actor_id, self.manager.pk)
        self.assertEqual(entry.reason, "Incorrect flag and typo in the description")
        self.assertEqual(entry.before_state["title"], "Access Warmup")
        self.assertEqual(entry.after_state["title"], "Corrected Warmup")
        self.assertIn("title", entry.after_state["changed_fields"])
        self.assertIn("flag", entry.after_state["changed_fields"])
        self.assertIn("fixed_points", entry.after_state["changed_fields"])

        challenge = Challenge.objects.get(pk=challenge_id)
        self.assertTrue(self.player_client.get(f"/api/v1/competition/challenges/{challenge_id}/").json()["solved"])
        self.assertTrue(Solve.objects.filter(challenge=challenge, user=self.player).exists())

        # New flag works for a new competitor, old flag does not.
        other = self.make_competitor("second@example.ac.tz", "second_player", RegistrationStatus.UNDER_REVIEW)
        other_client = self.participant_client(other)
        started = self.api_post(other_client, f"/api/v1/competition/challenges/{challenge_id}/start/", {})
        self.assertEqual(started.status_code, 200, started.content)
        wrong = self.api_post(
            other_client, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{access_test}"}
        )
        self.assertEqual(wrong.status_code, 200)
        self.assertFalse(wrong.json()["correct"])
        right = self.api_post(
            other_client, "/api/v1/competition/submissions/", {"challenge_id": challenge_id, "flag": "flag{corrected}"}
        )
        self.assertEqual(right.status_code, 200)
        self.assertTrue(right.json()["correct"])

    def test_replace_without_history_preserves_identity(self):
        challenge_id, _ = self.create_challenge(title="Original Challenge")
        replaced = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/replace/",
            {
                "title": "Replacement Challenge",
                "description": "Fresh replacement content",
                "category": "forensic",
                "difficulty": "MEDIUM",
                "fixed_points": 300,
                "flag": "flag{replacement}",
                "state": "PUBLISHED",
                "reason": "Original content was unsuitable",
            },
        )
        self.assertEqual(replaced.status_code, 200, replaced.content)
        body = replaced.json()
        self.assertEqual(body["mode"], "in_place")
        self.assertEqual(body["challenge"]["id"], challenge_id)
        self.assertEqual(body["challenge"]["title"], "Replacement Challenge")
        self.assertEqual(body["challenge"]["category_slug"], "forensic")
        self.assertEqual(body["challenge"]["state"], "PUBLISHED")
        entry = AuditLog.objects.filter(action_code="challenge.replaced", target_id=str(challenge_id)).latest("id")
        self.assertEqual(entry.after_state["title"], "Replacement Challenge")
        self.assertEqual(entry.actor_id, self.manager.pk)
        self.assertEqual(entry.reason, "Original content was unsuitable")

        self.start_and_solve(self.player_client, challenge_id, "flag{replacement}")

    def test_replace_with_history_creates_linked_record_and_keeps_scores(self):
        challenge_id, _ = self.create_challenge(title="Old Challenge")
        self.start_and_solve(self.player_client, challenge_id, "flag{access_test}")
        old = Challenge.objects.get(pk=challenge_id)
        score_before = scoring.ledger_total(self.event.pk, self.player.pk)
        solves_before = Solve.objects.filter(challenge_id=challenge_id).count()
        submissions_before = Submission.objects.filter(challenge_id=challenge_id).count()
        ledger_before = ScoreLedger.objects.filter(challenge_id=challenge_id).count()

        replaced = self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/replace/",
            {
                "title": "New Challenge",
                "description": "Different replacement challenge",
                "category": "reversing",
                "difficulty": "HARD",
                "fixed_points": 400,
                "flag": "flag{new_content}",
                "state": "PUBLISHED",
                "reason": "Challenge could not be repaired",
            },
        )
        self.assertEqual(replaced.status_code, 200, replaced.content)
        body = replaced.json()
        self.assertEqual(body["mode"], "new_record")
        new_id = body["challenge"]["id"]
        self.assertNotEqual(new_id, challenge_id)
        self.assertEqual(body["challenge"]["replaces_id"], challenge_id)
        self.assertTrue(body["warnings"])

        old.refresh_from_db()
        self.assertEqual(old.state, Challenge.State.DISABLED)
        new = Challenge.objects.get(pk=new_id)
        self.assertEqual(new.replaces_id, challenge_id)
        self.assertEqual(new.replacement_note, "Challenge could not be repaired")
        self.assertEqual(Solve.objects.filter(challenge=new).count(), 0)
        self.assertEqual(Submission.objects.filter(challenge=new).count(), 0)

        # Old records and scores are unchanged.
        self.assertEqual(Solve.objects.filter(challenge_id=challenge_id).count(), solves_before)
        self.assertEqual(Submission.objects.filter(challenge_id=challenge_id).count(), submissions_before)
        self.assertEqual(ScoreLedger.objects.filter(challenge_id=challenge_id).count(), ledger_before)
        self.assertEqual(scoring.ledger_total(self.event.pk, self.player.pk), score_before)

        # Old solvers do not get solved status on the new challenge.
        detail = self.player_client.get(f"/api/v1/competition/challenges/{new_id}/")
        self.assertEqual(detail.status_code, 200, detail.content)
        self.assertFalse(detail.json()["solved"])
        self.assertNotIn(challenge_id, self.listing_ids(self.player_client))
        self.assertIn(new_id, self.listing_ids(self.player_client))

        entry = AuditLog.objects.filter(action_code="challenge.replaced", target_id=str(challenge_id)).latest("id")
        self.assertEqual(entry.before_state["title"], "Old Challenge")
        self.assertEqual(entry.after_state["replacement_id"], new_id)
        self.assertEqual(entry.after_state["replacement_title"], "New Challenge")
        self.assertTrue(entry.after_state["history_preserved"])
        self.assertEqual(entry.actor_id, self.manager.pk)

    def test_upload_create_and_publish_validation(self):
        payload = {
            "event_id": self.event.pk,
            "title": "Fresh Upload",
            "description": "Uploaded challenge description",
            "category": "blockchain",
            "difficulty": "MEDIUM",
            "points_mode": "FIXED",
            "fixed_points": 200,
            "flag": "flag{fresh_upload}",
            "state": "PUBLISHED",
        }
        created = self.api_post(self.admin, "/api/v1/admin/challenges/", payload)
        self.assertEqual(created.status_code, 201, created.content)
        body = created.json()
        self.assertEqual(body["state"], "PUBLISHED")
        self.assertEqual(body["category_slug"], "blockchain")
        self.assertTrue(body["flag_configured"])
        self.assertIn(body["id"], self.listing_ids(self.player_client))
        self.assertTrue(
            AuditLog.objects.filter(action_code="challenge.created", target_id=str(body["id"]), actor=self.manager).exists()
        )
        self.assertTrue(
            AuditLog.objects.filter(action_code="challenge.published", target_id=str(body["id"]), actor=self.manager).exists()
        )

        upload = self.admin.post(
            f"/api/v1/admin/challenges/{body['id']}/attachments/",
            {"file": SimpleUploadedFile("notes.txt", b"new attachment", content_type="text/plain")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )
        self.assertEqual(upload.status_code, 201, upload.content)

        bad_category = self.api_post(
            self.admin, "/api/v1/admin/challenges/", {**payload, "title": "Bad Category", "category": "Miscellaneous"}
        )
        self.assertEqual(bad_category.status_code, 400, bad_category.content)

        no_flag = self.api_post(
            self.admin,
            "/api/v1/admin/challenges/",
            {**payload, "title": "No Flag", "flag": "", "state": "PUBLISHED"},
        )
        self.assertEqual(no_flag.status_code, 400, no_flag.content)

        bad_file = self.admin.post(
            f"/api/v1/admin/challenges/{body['id']}/attachments/",
            {"file": SimpleUploadedFile("malware.exe", b"MZ\x90\x00", content_type="application/octet-stream")},
            format="multipart",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin),
        )
        self.assertEqual(bad_file.status_code, 400, bad_file.content)

        # Manager without challenge.flag cannot set a flag.
        no_flag_manager = self.make_admin("noflag@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        no_flag_client = self.admin_client(no_flag_manager)
        denied = self.api_post(
            no_flag_client,
            "/api/v1/admin/challenges/",
            {**payload, "title": "No Flag Permission", "state": "DRAFT"},
        )
        self.assertEqual(denied.status_code, 403, denied.content)

    def test_permission_enforcement_and_history_access(self):
        challenge_id, _ = self.create_challenge()
        competitor = self.player_client
        guest_user = self.make_competitor(
            "guest@example.ac.tz", "guest_viewer", RegistrationStatus.APPROVED, category="GUEST", audience="GUEST"
        )
        guest_client = self.participant_client(guest_user)

        for client in (competitor, guest_client):
            self.assertEqual(
                self.api_post(client, f"/api/v1/admin/challenges/{challenge_id}/block/", {"reason": "other"}).status_code,
                403,
            )
            self.assertEqual(
                self.api_post(client, f"/api/v1/admin/challenges/{challenge_id}/unblock/", {}).status_code, 403
            )
            self.assertEqual(
                self.api_post(client, f"/api/v1/admin/challenges/{challenge_id}/repair/", {"title": "Hacked"}).status_code,
                403,
            )
            self.assertEqual(
                self.api_post(client, f"/api/v1/admin/challenges/{challenge_id}/replace/", {"title": "Hacked"}).status_code,
                403,
            )
            self.assertEqual(client.get("/api/v1/admin/challenges/history/").status_code, 403)

        # Admin without challenge.manage cannot block or repair.
        auditor = self.make_admin("auditor@example.ac.tz", role=RoleName.AUDITOR)
        auditor_client = self.admin_client(auditor)
        self.assertEqual(
            self.api_post(auditor_client, f"/api/v1/admin/challenges/{challenge_id}/block/", {"reason": "other"}).status_code,
            403,
        )
        self.assertEqual(
            self.api_post(auditor_client, f"/api/v1/admin/challenges/{challenge_id}/repair/", {"title": "No"}).status_code,
            403,
        )
        # Auditors can read the challenge history as administrators.
        self.assertEqual(auditor_client.get("/api/v1/admin/challenges/history/").status_code, 200)

        # Manager without challenge.flag cannot change the flag through repair.
        no_flag_manager = self.make_admin("noflag@example.ac.tz", role=RoleName.CHALLENGE_MANAGER)
        no_flag_client = self.admin_client(no_flag_manager)
        denied = self.api_post(
            no_flag_client,
            f"/api/v1/admin/challenges/{challenge_id}/repair/",
            {"title": "Allowed Title", "flag": "flag{forbidden}", "reason": "try flag"},
        )
        self.assertEqual(denied.status_code, 403, denied.content)
        allowed = self.api_post(
            no_flag_client,
            f"/api/v1/admin/challenges/{challenge_id}/repair/",
            {"title": "Allowed Title", "reason": "typo"},
        )
        self.assertEqual(allowed.status_code, 200, allowed.content)
        self.assertEqual(allowed.json()["title"], "Allowed Title")

    def test_history_filters_and_entries(self):
        challenge_id, _ = self.create_challenge()
        self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/repair/",
            {"title": "Repaired title", "reason": "fix instructions"},
        )
        self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/block/",
            {"reason": "security_issue"},
        )
        self.api_post(self.admin, f"/api/v1/admin/challenges/{challenge_id}/unblock/", {})
        self.api_post(
            self.admin,
            f"/api/v1/admin/challenges/{challenge_id}/replace/",
            {
                "title": "Replacement",
                "description": "Replacement content",
                "category": "web",
                "flag": "flag{history_replace}",
                "state": "DRAFT",
                "reason": "replace test",
            },
        )
        self.api_post(self.admin, f"/api/v1/admin/challenges/{challenge_id}/flag/", {"flag": "flag{rotated}", "reason": "rotate"})

        all_response = self.admin.get(f"/api/v1/admin/challenges/history/?event={self.event.pk}")
        self.assertEqual(all_response.status_code, 200, all_response.content)
        data = all_response.json()
        self.assertGreaterEqual(data["count"], 7)
        self.assertEqual(
            [item["key"] for item in data["filters"]],
            ["ALL", "BLOCKED", "UNBLOCKED", "CREATED", "EDITED", "REPLACED", "PUBLISHED", "ARCHIVED"],
        )
        first = data["results"][0]
        self.assertEqual(first["actor"]["username"], self.manager.username)
        self.assertTrue(first["created_at"])
        self.assertTrue(first["challenge_title"])
        self.assertTrue(first["action_label"])

        def filtered(key):
            response = self.admin.get(f"/api/v1/admin/challenges/history/?filter={key}&event={self.event.pk}")
            self.assertEqual(response.status_code, 200, response.content)
            return response.json()["results"]

        self.assertTrue(filtered("BLOCKED"))
        self.assertTrue(all(item["action_code"] == "challenge.blocked" for item in filtered("BLOCKED")))
        blocked_entry = filtered("BLOCKED")[0]
        self.assertEqual(blocked_entry["reason"], "security_issue")
        self.assertEqual(blocked_entry["actor"]["username"], self.manager.username)
        self.assertEqual(blocked_entry["challenge_id"], challenge_id)
        self.assertTrue(filtered("UNBLOCKED"))
        self.assertTrue(all(item["action_code"] == "challenge.unblocked" for item in filtered("UNBLOCKED")))
        self.assertTrue(filtered("CREATED"))
        self.assertTrue(filtered("EDITED"))
        self.assertTrue(filtered("REPLACED"))
        self.assertTrue(filtered("PUBLISHED"))
        replaced_entry = filtered("REPLACED")[0]
        self.assertEqual(replaced_entry["reason"], "replace test")

        per_challenge = self.admin.get(
            f"/api/v1/admin/challenges/history/?challenge={challenge_id}&event={self.event.pk}"
        )
        self.assertEqual(per_challenge.status_code, 200, per_challenge.content)
        self.assertTrue(all(item["challenge_id"] == challenge_id for item in per_challenge.json()["results"]))

        search = self.admin.get(f"/api/v1/admin/challenges/history/?search=security_issue&event={self.event.pk}")
        self.assertEqual(search.status_code, 200, search.content)
        self.assertEqual(len(search.json()["results"]), 1)

        bad_filter = self.admin.get("/api/v1/admin/challenges/history/?filter=NOPE")
        self.assertEqual(bad_filter.status_code, 400, bad_filter.content)
        self.assertEqual(APIClient().get("/api/v1/admin/challenges/history/").status_code, 401)

    def test_blocking_a_draft_does_not_publish_on_unblock(self):
        draft_id, _ = self.create_challenge(title="Draft Review", flag="flag{draft_review}", publish=False)
        blocked = self.api_post(self.admin, f"/api/v1/admin/challenges/{draft_id}/block/", {"reason": "under_review"})
        self.assertEqual(blocked.status_code, 200, blocked.content)
        self.assertEqual(blocked.json()["blocked_from_state"], "DRAFT")
        restored = self.api_post(self.admin, f"/api/v1/admin/challenges/{draft_id}/unblock/", {})
        self.assertEqual(restored.json()["state"], "DRAFT")

    def test_migration_and_model_fields_present(self):
        from django.db.migrations.loader import MigrationLoader

        loader = MigrationLoader(None, ignore_no_migrations=True)
        self.assertIn(("challenges", "0008_challenge_blocking_and_replacement"), loader.disk_migrations)
        field_names = {field.name for field in Challenge._meta.get_fields()}
        for name in ("blocked_at", "blocked_by", "block_reason", "blocked_from_state", "replaces", "replacement_note"):
            self.assertIn(name, field_names)
        self.assertIn("BLOCKED", Challenge.State.values)
