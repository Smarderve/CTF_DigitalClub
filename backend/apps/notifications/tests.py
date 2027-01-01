import json
import queue
from datetime import timedelta
from io import StringIO

from asgiref.sync import async_to_sync
from django.contrib.sessions.models import Session
from django.core.management import call_command
from django.db import transaction
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from apps.accounts.models import PermissionGrant, User
from apps.accounts.roles import RoleName
from apps.announcements.models import Announcement
from apps.challenges import services as challenge_services
from apps.challenges.categories import category_reference_for_event
from apps.challenges.models import Challenge
from apps.challenges.services import start_challenge_attempt
from apps.events.models import Event
from apps.notifications import events as notification_events
from apps.notifications import live as live_notifications
from apps.notifications import services as notification_services
from apps.notifications.models import Notification, NotificationPreference
from apps.notifications.sessions import session_is_valid_for_stream
from apps.submissions.services import submit_flag
from apps.registrations.models import Registration, RegistrationStatus
from apps.registrations.tests.helpers import Phase2TestMixin


def consume_streaming_response(response):
    async def collect():
        chunks = []
        async for chunk in response.streaming_content:
            chunks.append(chunk)
        return b"".join(chunks)

    return async_to_sync(collect)()


def parse_sse(body: bytes):
    events = []
    for block in body.decode("utf-8").split("\n\n"):
        if not block.strip() or block.lstrip().startswith(":"):
            continue
        event_name = None
        data = None
        event_id = None
        for line in block.splitlines():
            if line.startswith("event: "):
                event_name = line[7:]
            elif line.startswith("data: "):
                data = json.loads(line[6:])
            elif line.startswith("id: "):
                event_id = int(line[4:])
        if event_name:
            events.append({"event": event_name, "data": data, "id": event_id})
    return events


class NotificationSystemTests(Phase2TestMixin, APITestCase):
    def setUp(self):
        self.kiut = self.make_university("KIUT", "Kampala International University in Tanzania")
        self.udsm = self.make_university("UDSM", "University of Dar es Salaam")
        now = timezone.now()
        self.event = self.make_event(
            state=Event.State.ACTIVE,
            slug="notification-event",
            starts_at=now - timedelta(hours=1),
            ends_at=now + timedelta(hours=5),
        )
        self.allocate(self.event, self.kiut, competitor_limit=20, guest_limit=20)
        self.allocate(self.event, self.udsm, competitor_limit=20, guest_limit=20)
        self.admin = self.make_admin("notifadmin@example.ac.tz")
        PermissionGrant.objects.create(user=self.admin, permission_code="challenge.flag", reason="test setup")
        self.admin.clear_permission_cache()
        self.admin_client = self.admin_client(self.admin)

        self.competitor = self._registered("alpha@example.ac.tz", "alpha", self.kiut, "COMPETITOR", "REG/A1")
        self.competitor2 = self._registered("beta@example.ac.tz", "beta", self.udsm, "COMPETITOR", "REG/B1")
        self.guest = self._registered("guest@example.ac.tz", "guest", self.kiut, "GUEST", "")

        self.alpha_client = self.participant_client(self.competitor)
        self.beta_client = self.participant_client(self.competitor2)
        self.guest_client = self.participant_client(self.guest)

    def _registered(self, email, username, university, audience, registration_number):
        category = "GUEST" if audience == "GUEST" else "COMPETITOR"
        user = self.make_participant(
            email,
            category=category,
            university=university,
            registration_number=registration_number or "",
        )
        user.username = username
        user.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=user,
            university=university,
            audience=audience,
            status=RegistrationStatus.APPROVED,
            registration_number=registration_number,
            registration_number_normalized=registration_number,
        )
        return user

    def _create_announcement(self, **overrides):
        payload = {
            "event_id": self.event.pk,
            "title": "New Challenges Uploaded",
            "body": "New cybersecurity challenges have been added. Visit Challenges to explore them.",
            "category": "CHALLENGES",
            "target_type": "ALL",
            "action_url": "/challenges",
        }
        payload.update(overrides)
        response = self.api_post(self.admin_client, "/api/v1/admin/announcements/", payload)
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()

    def _publish(self, announcement_id):
        response = self.api_post(self.admin_client, f"/api/v1/admin/announcements/{announcement_id}/publish/", {})
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def _run_scheduled_notifications(self):
        call_command("process_scheduled_notifications", stdout=StringIO())

    def test_targeting_shared_content_read_stats_and_authorization(self):
        university_announcement = self._create_announcement(
            title="KIUT Update",
            target_type="UNIVERSITY",
            target_university_id=self.kiut.pk,
        )
        self._publish(university_announcement["id"])

        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()
        beta_items = self.beta_client.get("/api/v1/notifications/").json()
        guest_items = self.guest_client.get("/api/v1/notifications/").json()
        self.assertEqual(alpha_items["unread_count"], 1)
        self.assertEqual(guest_items["unread_count"], 1)  # KIUT guest is registered at the targeted university.
        self.assertEqual(beta_items["unread_count"], 0)
        self.assertEqual(beta_items["results"], [])
        self.assertEqual(alpha_items["results"][0]["title"], "KIUT Update")
        self.assertEqual(alpha_items["results"][0]["action_url"], "/challenges")
        self.assertEqual(alpha_items["results"][0]["category"], "CHALLENGES")

        # Content is stored once; delivery state is per recipient.
        announcement = Announcement.objects.get(pk=university_announcement["id"])
        self.assertEqual(announcement.title, "KIUT Update")
        deliveries = Notification.objects.filter(announcement=announcement)
        self.assertEqual(deliveries.count(), 2)
        self.assertTrue(all(row.title == "" and row.message == "" for row in deliveries))

        # Individual targeting reaches only the selected participant.
        individual = self._create_announcement(
            title="Only Alpha",
            body="This private message is for alpha only.",
            target_type="INDIVIDUALS",
            target_user_ids=[self.competitor.pk],
            category="ANNOUNCEMENT",
            action_url="",
        )
        self._publish(individual["id"])
        self.assertEqual(self.alpha_client.get("/api/v1/notifications/").json()["unread_count"], 2)
        self.assertEqual(self.guest_client.get("/api/v1/notifications/").json()["unread_count"], 1)
        self.assertEqual(self.beta_client.get("/api/v1/notifications/").json()["unread_count"], 0)
        private_delivery = Notification.objects.get(announcement_id=individual["id"])
        self.assertEqual(private_delivery.user_id, self.competitor.pk)

        # Participants cannot see or mark another participant's notification as read.
        self.assertEqual(self.beta_client.get(f"/api/v1/notifications/{private_delivery.pk}/").status_code, 404)
        self.assertEqual(
            self.api_post(self.beta_client, f"/api/v1/notifications/{private_delivery.pk}/read/", {}).status_code,
            404,
        )
        self.assertEqual(APIClient().get("/api/v1/notifications/").status_code, 401)
        forbidden = self.api_post(
            self.alpha_client,
            "/api/v1/admin/announcements/",
            {"event_id": self.event.pk, "title": "Fake", "body": "Not allowed", "target_type": "ALL"},
        )
        self.assertEqual(forbidden.status_code, 403)
        self.assertEqual(
            self.api_post(self.alpha_client, f"/api/v1/admin/announcements/{individual['id']}/publish/", {}).status_code,
            403,
        )

        # Only an explicit open/read action marks a notification read.
        before = self.alpha_client.get("/api/v1/notifications/").json()
        self.assertEqual(before["unread_count"], 2)
        read = self.api_post(self.alpha_client, f"/api/v1/notifications/{private_delivery.pk}/read/", {})
        self.assertEqual(read.status_code, 200, read.content)
        self.assertTrue(read.json()["read"])
        self.assertEqual(read.json()["unread_count"], 1)
        self.assertEqual(self.beta_client.get("/api/v1/notifications/").json()["unread_count"], 0)

        # Analytics show actual recipients and read statistics.
        listing = self.admin_client.get("/api/v1/admin/announcements/").json()
        self.assertEqual(listing["analytics"]["total_published"], 2)
        self.assertEqual(listing["analytics"]["total_recipients"], 3)
        self.assertEqual(listing["analytics"]["total_read"], 1)
        self.assertEqual(listing["analytics"]["total_unread"], 2)
        self.assertAlmostEqual(listing["analytics"]["read_percentage"], 33.3, places=1)
        published_item = next(item for item in listing["results"] if item["id"] == individual["id"])
        self.assertEqual(published_item["stats"]["intended_recipients"], 1)
        self.assertEqual(published_item["stats"]["read_count"], 1)
        self.assertEqual(published_item["stats"]["read_percentage"], 100)

        # Mark-all is scoped to the authenticated participant.
        all_read = self.api_post(self.alpha_client, "/api/v1/notifications/read-all/", {})
        self.assertEqual(all_read.json()["unread_count"], 0)
        self.assertEqual(self.guest_client.get("/api/v1/notifications/").json()["unread_count"], 1)

    def test_notification_preferences_persist_and_essential_categories_are_protected(self):
        default = self.alpha_client.get("/api/v1/notifications/settings/")
        self.assertEqual(default.status_code, 200)
        self.assertTrue(default.json()["sound_enabled"])
        self.assertEqual(default.json()["sound_tone"], "CHIME")
        self.assertEqual(default.json()["default_sound_tone"], "CHIME")
        self.assertEqual(
            [item["value"] for item in default.json()["available_sound_tones"]],
            ["CHIME", "SOFT", "BELL"],
        )
        self.assertTrue(default.json()["in_app_enabled"])

        updated = self.alpha_client.patch(
            "/api/v1/notifications/settings/",
            {"sound_enabled": False, "sound_tone": "BELL", "disabled_categories": ["CHALLENGES"]},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.alpha_client),
        )
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertFalse(updated.json()["sound_enabled"])
        self.assertEqual(updated.json()["sound_tone"], "BELL")
        self.assertEqual(updated.json()["disabled_categories"], ["CHALLENGES"])
        self.assertTrue(
            NotificationPreference.objects.filter(user=self.competitor, sound_enabled=False, sound_tone="BELL").exists()
        )

        # A fresh login session sees the persisted preferences.
        fresh_client = self.participant_client(self.competitor)
        persisted = fresh_client.get("/api/v1/notifications/settings/").json()
        self.assertFalse(persisted["sound_enabled"])
        self.assertEqual(persisted["sound_tone"], "BELL")
        self.assertEqual(persisted["disabled_categories"], ["CHALLENGES"])

        invalid_tone = self.alpha_client.patch(
            "/api/v1/notifications/settings/",
            {"sound_tone": "NOT_A_TONE"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.alpha_client),
        )
        self.assertEqual(invalid_tone.status_code, 400)

        restored = self.alpha_client.patch(
            "/api/v1/notifications/settings/",
            {"sound_tone": "CHIME"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.alpha_client),
        )
        self.assertEqual(restored.status_code, 200, restored.content)
        self.assertEqual(restored.json()["sound_tone"], "CHIME")

        blocked = self.alpha_client.patch(
            "/api/v1/notifications/settings/",
            {"disabled_categories": ["SECURITY"]},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.alpha_client),
        )
        self.assertEqual(blocked.status_code, 400)
        blocked_account = self.alpha_client.patch(
            "/api/v1/notifications/settings/",
            {"disabled_categories": ["ACCOUNT"]},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.alpha_client),
        )
        self.assertEqual(blocked_account.status_code, 400)
        self.assertEqual(
            self.alpha_client.patch(
                "/api/v1/notifications/settings/",
                {"sound_enabled": False},
                format="json",
                HTTP_X_CSRFTOKEN=self.csrf_token(self.alpha_client),
            ).status_code,
            200,
        )
        self.assertTrue(NotificationPreference.objects.filter(user=self.competitor).exists())
        self.assertFalse(NotificationPreference.objects.filter(user=self.competitor2).exists())

    def _create_challenge(self, title, category="Web", flag="flag{notification_test}"):
        response = self.api_post(
            self.admin_client,
            "/api/v1/admin/challenges/",
            {
                "event_id": self.event.pk,
                "title": title,
                "description": "Challenge description for notification testing.",
                "category": category,
                "difficulty": "EASY",
                "points_mode": "FIXED",
                "fixed_points": 100,
                "initial_points": 500,
                "minimum_points": 100,
                "decay_span": 10,
            },
        )
        self.assertEqual(response.status_code, 201, response.content)
        challenge_id = response.json()["id"]
        flag_response = self.api_post(
            self.admin_client,
            f"/api/v1/admin/challenges/{challenge_id}/flag/",
            {"flag": flag, "reason": "test"},
        )
        self.assertEqual(flag_response.status_code, 200, flag_response.content)
        return challenge_id

    def test_automatic_challenge_notifications_are_grouped_deduplicated_and_lock_only_when_configured(self):
        first_id = self._create_challenge("Alpha Web", flag="flag{alpha_web}")
        second_id = self._create_challenge("Beta Web", flag="flag{beta_web}")

        bulk = self.api_post(
            self.admin_client,
            "/api/v1/admin/challenges/bulk-publish/",
            {"challenge_ids": [first_id, second_id]},
        )
        self.assertEqual(bulk.status_code, 200, bulk.content)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        challenge_notices = [item for item in alpha_items if item["category"] == "CHALLENGES"]
        titles = [item["title"] for item in challenge_notices]
        self.assertEqual(titles.count("New Challenges Uploaded"), 1)
        self.assertEqual(titles.count("New Challenge Category"), 1)
        self.assertEqual(self.beta_client.get("/api/v1/notifications/").json()["unread_count"], 2)
        self.assertEqual(self.guest_client.get("/api/v1/notifications/").json()["unread_count"], 0)

        # Repeating the same operation and unrelated reads do not duplicate notifications.
        again = self.api_post(
            self.admin_client,
            "/api/v1/admin/challenges/bulk-publish/",
            {"challenge_ids": [first_id, second_id]},
        )
        self.assertEqual(again.status_code, 200)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(len([item for item in alpha_items if item["category"] == "CHALLENGES"]), 2)

        # Single publish triggers a new challenge notification.
        third_id = self._create_challenge("Crypto One", category="Crypto", flag="flag{crypto_one}")
        published = self.admin_client.patch(
            f"/api/v1/admin/challenges/{third_id}/",
            {"state": "PUBLISHED"},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin_client),
        )
        self.assertEqual(published.status_code, 200, published.content)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "New Challenge Available"), 1)

        # Important update notification is deduplicated for the same material state.
        update_payload = {"description": "Updated challenge description with a new hint."}
        for _ in range(2):
            updated = self.admin_client.patch(
                f"/api/v1/admin/challenges/{third_id}/",
                update_payload,
                format="json",
                HTTP_X_CSRFTOKEN=self.csrf_token(self.admin_client),
            )
            self.assertEqual(updated.status_code, 200, updated.content)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Challenge Updated"), 1)

        # All 50 seeded-style challenges remain available when no lock is configured.
        unconfigured = Challenge.objects.get(pk=first_id)
        self.assertIsNone(unconfigured.lock_at)
        self.assertTrue(unconfigured.is_released)

        # Scheduling a lock notifies once; the locked challenge becomes unavailable after the scheduled time.
        future_lock = (timezone.now() + timedelta(minutes=15)).isoformat()
        scheduled = self.admin_client.patch(
            f"/api/v1/admin/challenges/{third_id}/",
            {"lock_at": future_lock},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin_client),
        )
        self.assertEqual(scheduled.status_code, 200, scheduled.content)
        self.assertEqual(scheduled.json()["lock_at"], future_lock)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Challenge Lock Scheduled"), 1)
        self.assertTrue(Challenge.objects.get(pk=third_id).is_released)

        past_lock = (timezone.now() - timedelta(seconds=5)).isoformat()
        self.admin_client.patch(
            f"/api/v1/admin/challenges/{third_id}/",
            {"lock_at": past_lock},
            format="json",
            HTTP_X_CSRFTOKEN=self.csrf_token(self.admin_client),
        )
        self._run_scheduled_notifications()
        locked = Challenge.objects.get(pk=third_id)
        self.assertIsNotNone(locked.locked_at)
        self.assertFalse(locked.is_released)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Challenges Locked"), 1)
        listing = self.alpha_client.get("/api/v1/competition/challenges/").json()
        self.assertNotIn(third_id, [item["id"] for item in listing["challenges"]])
        # Other challenges remain available.
        self.assertIn(first_id, [item["id"] for item in listing["challenges"]])

        # Repeated scheduled runs and HTTP reads do not duplicate the lock notification.
        self._run_scheduled_notifications()
        self.alpha_client.get("/api/v1/notifications/")
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Challenges Locked"), 1)

        # Explicit lock operation notifies once too.
        lock_now = self.api_post(self.admin_client, f"/api/v1/admin/challenges/{first_id}/lock/", {})
        self.assertEqual(lock_now.status_code, 200, lock_now.content)
        self.assertTrue(lock_now.json()["is_locked"])
        self.api_post(self.admin_client, f"/api/v1/admin/challenges/{first_id}/lock/", {})
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Challenge Locked"), 1)

    def test_competition_reminders_follow_configured_end_and_do_not_duplicate(self):
        # Far-future end time produces no reminder.
        self.event.ends_at = timezone.now() + timedelta(hours=5)
        self.event.save(update_fields=["ends_at"])
        self._run_scheduled_notifications()
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertFalse(any(item["title"] == "Competition Ending Soon" for item in alpha_items))

        # Move the configured end time inside the reminder window. Reads do not process it.
        configured_end = (timezone.now() + timedelta(minutes=12)).replace(microsecond=0)
        self.event.ends_at = configured_end
        self.event.save(update_fields=["ends_at"])
        before_schedule = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertFalse(any(item["title"] == "Competition Ending Soon" for item in before_schedule))
        self._run_scheduled_notifications()
        self._run_scheduled_notifications()
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        reminders = [item for item in alpha_items if item["title"] == "Competition Ending Soon"]
        self.assertEqual(len(reminders), 1)
        local_end = timezone.localtime(configured_end)
        self.assertIn(local_end.strftime("%d %b %Y"), reminders[0]["message"])
        self.assertEqual(reminders[0]["event"]["slug"], self.event.slug)
        self.assertEqual(reminders[0]["action_url"], "/challenges")

        # Reaching the end produces one ending notification.
        self.event.ends_at = timezone.now() - timedelta(minutes=1)
        self.event.save(update_fields=["ends_at"])
        for _ in range(2):
            self._run_scheduled_notifications()
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Competition Ended"), 1)
        self.assertEqual(self.beta_client.get("/api/v1/notifications/").json()["unread_count"], 2)

    def test_competition_start_and_results_notifications(self):
        now = timezone.now()
        self.event.state = Event.State.REGISTRATION_CLOSED
        self.event.starts_at = now - timedelta(minutes=5)
        self.event.ends_at = now + timedelta(hours=2)
        self.event.save(update_fields=["state", "starts_at", "ends_at"])

        started = self.api_post(
            self.admin_client,
            f"/api/v1/admin/events/{self.event.pk}/transitions/",
            {"to_state": "ACTIVE", "reason": "Start on schedule"},
        )
        self.assertEqual(started.status_code, 200, started.content)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        self.assertEqual(sum(1 for item in alpha_items if item["title"] == "Competition Started"), 1)

        completed = self.api_post(
            self.admin_client,
            f"/api/v1/admin/events/{self.event.pk}/transitions/",
            {"to_state": "COMPLETED", "reason": "Finished"},
        )
        self.assertEqual(completed.status_code, 200, completed.content)
        published = self.api_post(
            self.admin_client,
            f"/api/v1/admin/events/{self.event.pk}/publish-results/",
            {"reason": "Verified final results"},
        )
        self.assertEqual(published.status_code, 200, published.content)
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        titles = [item["title"] for item in alpha_items]
        self.assertIn("Competition Ended", titles)
        self.assertEqual(titles.count("Final Results Published"), 1)
        self.assertEqual(titles.count("Certificates Available"), 1)
        # Repeated publish does not create duplicate notifications.
        self.api_post(
            self.admin_client,
            f"/api/v1/admin/events/{self.event.pk}/publish-results/",
            {"reason": "Repeat"},
        )
        alpha_items = self.alpha_client.get("/api/v1/notifications/").json()["results"]
        titles = [item["title"] for item in alpha_items]
        self.assertEqual(titles.count("Final Results Published"), 1)
        self.assertEqual(titles.count("Certificates Available"), 1)
        self.assertEqual(titles.count("Competition Ended"), 1)

    def test_notification_get_does_not_run_scheduled_processing(self):
        self.event.ends_at = timezone.now() + timedelta(minutes=10)
        self.event.save(update_fields=["ends_at"])
        response = self.alpha_client.get("/api/v1/notifications/")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(any(item["title"] == "Competition Ending Soon" for item in response.json()["results"]))
        count_before = self.alpha_client.get("/api/v1/notifications/count/").json()["unread_count"]
        self.assertEqual(count_before, 0)
        self._run_scheduled_notifications()
        response = self.alpha_client.get("/api/v1/notifications/")
        self.assertEqual(
            sum(1 for item in response.json()["results"] if item["title"] == "Competition Ending Soon"),
            1,
        )
        self._run_scheduled_notifications()
        response = self.alpha_client.get("/api/v1/notifications/")
        self.assertEqual(
            sum(1 for item in response.json()["results"] if item["title"] == "Competition Ending Soon"),
            1,
        )

    def test_stream_rejects_anonymous_bad_origin_and_inactive_accounts(self):
        stream_path = "/api/v1/notifications/stream/"
        self.assertEqual(APIClient().get(stream_path).status_code, 401)
        bad_origin = self.alpha_client.get(stream_path, HTTP_ORIGIN="https://evil.example")
        self.assertEqual(bad_origin.status_code, 403)

        suspended_client = self.participant_client(self.guest)
        self.guest.account_status = User.AccountStatus.SUSPENDED
        self.guest.save(update_fields=["account_status"])
        self.assertEqual(suspended_client.get(stream_path).status_code, 403)

        self.competitor.is_active = False
        self.competitor.save(update_fields=["is_active"])
        self.assertEqual(self.alpha_client.get(stream_path).status_code, 401)

    def test_stream_session_revalidation_detects_revocation_and_account_change(self):
        session_key = self.alpha_client.cookies["kiut_sessionid"].value
        self.assertTrue(session_is_valid_for_stream(self.competitor.pk, session_key))
        self.assertFalse(session_is_valid_for_stream(self.competitor2.pk, session_key))
        Session.objects.filter(session_key=session_key).delete()
        self.assertFalse(session_is_valid_for_stream(self.competitor.pk, session_key))

        fresh_client = self.participant_client(self.competitor)
        fresh_key = fresh_client.cookies["kiut_sessionid"].value
        self.assertTrue(session_is_valid_for_stream(self.competitor.pk, fresh_key))
        self.competitor.account_status = User.AccountStatus.SUSPENDED
        self.competitor.save(update_fields=["account_status"])
        self.assertFalse(session_is_valid_for_stream(self.competitor.pk, fresh_key))

    def test_stream_replays_all_categories_only_for_the_owner_and_after_cursor(self):
        categories = list(Notification.Category.values)
        created_ids = []
        for category in categories:
            item = notification_services.notify(
                user=self.competitor,
                kind=Notification.Kind.ANNOUNCEMENT,
                category=category,
                title=f"Alpha {category}",
                message=f"Private {category} message",
            )
            created_ids.append(item.pk)
        beta_item = notification_services.notify(
            user=self.competitor2,
            kind=Notification.Kind.ANNOUNCEMENT,
            category=Notification.Category.ACCOUNT,
            title="Beta private message",
            message="Do not leak this to alpha",
        )

        stream_path = "/api/v1/notifications/stream/"
        with self.settings(NOTIFICATION_STREAM_DURATION_SECONDS=0.03, NOTIFICATION_STREAM_HEARTBEAT_SECONDS=10):
            response = self.alpha_client.get(stream_path, HTTP_LAST_EVENT_ID="0")
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response["Content-Type"].startswith("text/event-stream"))
            self.assertEqual(response["X-Accel-Buffering"], "no")
            events = parse_sse(consume_streaming_response(response))
        ready = [event for event in events if event["event"] == "connection.ready"]
        created = [event for event in events if event["event"] == "notification.created"]
        self.assertEqual(len(ready), 1)
        self.assertEqual(len(created), len(categories))
        self.assertEqual({event["data"]["notification"]["category"] for event in created}, set(categories))
        self.assertEqual([event["id"] for event in created], sorted(created_ids))
        self.assertNotIn("Beta private message", [event["data"]["notification"]["title"] for event in created])
        self.assertNotIn(beta_item.pk, [event["id"] for event in created])
        self.assertTrue(all(event["data"]["unread_count"] == len(categories) for event in created))

        cursor = created_ids[2]
        with self.settings(NOTIFICATION_STREAM_DURATION_SECONDS=0.03, NOTIFICATION_STREAM_HEARTBEAT_SECONDS=10):
            response = self.alpha_client.get(stream_path, {"last_event_id": cursor})
            events = parse_sse(consume_streaming_response(response))
        replayed = [event for event in events if event["event"] == "notification.created"]
        self.assertEqual([event["id"] for event in replayed], sorted(created_ids[3:]))
        self.assertTrue(all(event["id"] > cursor for event in replayed))

        # Without a cursor the stream starts at the latest notification and does not replay history.
        with self.settings(NOTIFICATION_STREAM_DURATION_SECONDS=0.02, NOTIFICATION_STREAM_HEARTBEAT_SECONDS=10):
            response = self.alpha_client.get(stream_path)
            events = parse_sse(consume_streaming_response(response))
        self.assertEqual([event for event in events if event["event"] == "notification.created"], [])

    def test_transaction_safe_dispatch_read_events_announcement_delivery_and_rollback(self):
        hub = notification_events.hub
        hub.clear_for_tests()
        subscription = hub.subscribe(self.competitor.pk)
        self.assertIsNotNone(subscription)
        try:
            with self.captureOnCommitCallbacks(execute=True):
                notification = notification_services.notify(
                    user=self.competitor,
                    kind=Notification.Kind.ACCOUNT,
                    category=Notification.Category.ACCOUNT,
                    title="Committed notice",
                    message="Saved first, published after commit.",
                )
            event = subscription.queue.get(timeout=1)
            self.assertEqual(event.event, "notification.created")
            self.assertEqual(event.event_id, notification.pk)
            self.assertEqual(event.data["notification"]["title"], "Committed notice")

            with self.captureOnCommitCallbacks(execute=True):
                notification_services.mark_notification_read(
                    user=self.competitor, notification_id=notification.pk
                )
            read_event = subscription.queue.get(timeout=1)
            self.assertEqual(read_event.event, "notification.read")
            self.assertEqual(read_event.data["notification_id"], notification.pk)
            self.assertEqual(read_event.data["unread_count"], 0)
            self.assertIsNone(read_event.event_id)

            with self.captureOnCommitCallbacks(execute=True):
                notification_services.notify(
                    user=self.competitor,
                    kind=Notification.Kind.ACCOUNT,
                    category=Notification.Category.ACCOUNT,
                    title="Second notice",
                    message="Second message",
                )
            subscription.queue.get(timeout=1)
            with self.captureOnCommitCallbacks(execute=True):
                notification_services.mark_all_read(user=self.competitor)
            count_event = subscription.queue.get(timeout=1)
            self.assertEqual(count_event.event, "notification.count_updated")
            self.assertEqual(count_event.data["unread_count"], 0)

            announcement = self._create_announcement(title="Broadcast event", target_type="ALL")
            with self.captureOnCommitCallbacks(execute=True):
                self._publish(announcement["id"])
            announcement_event = subscription.queue.get(timeout=1)
            self.assertEqual(announcement_event.event, "notification.created")
            self.assertEqual(announcement_event.data["notification"]["title"], "Broadcast event")

            # Drain events from the broadcast for alpha, then confirm a rollback publishes nothing.
            while True:
                try:
                    subscription.queue.get_nowait()
                except queue.Empty:
                    break
            with self.captureOnCommitCallbacks(execute=True):
                try:
                    with transaction.atomic():
                        notification_services.notify(
                            user=self.competitor,
                            kind=Notification.Kind.ACCOUNT,
                            category=Notification.Category.ACCOUNT,
                            title="Rolled back notice",
                            message="Must not be delivered",
                        )
                        raise RuntimeError("force rollback")
                except RuntimeError:
                    pass
            self.assertFalse(Notification.objects.filter(title="Rolled back notice").exists())
            self.assertTrue(subscription.queue.empty())
        finally:
            hub.unsubscribe(subscription)
            hub.clear_for_tests()

    def test_stream_heartbeat_connection_limits_and_slow_consumer_overflow(self):
        hub = notification_events.hub
        hub.clear_for_tests()
        stream_path = "/api/v1/notifications/stream/"
        try:
            with self.settings(
                NOTIFICATION_STREAM_DURATION_SECONDS=0.035,
                NOTIFICATION_STREAM_HEARTBEAT_SECONDS=0.01,
                NOTIFICATION_STREAM_SESSION_CHECK_SECONDS=10,
            ):
                response = self.alpha_client.get(stream_path)
                self.assertEqual(response.status_code, 200)
                body = consume_streaming_response(response)
            self.assertIn(b": ping", body)
            self.assertIn(b"event: connection.ready", body)

            with self.settings(NOTIFICATION_STREAM_MAX_CONNECTIONS_PER_USER=1):
                held = hub.subscribe(self.competitor.pk)
                self.assertIsNotNone(held)
                try:
                    limited = self.alpha_client.get(stream_path)
                    self.assertEqual(limited.status_code, 429)
                finally:
                    hub.unsubscribe(held)

            with self.settings(NOTIFICATION_STREAM_QUEUE_SIZE=1):
                slow = hub.subscribe(self.competitor.pk)
                self.assertIsNotNone(slow)
                try:
                    hub.publish_event(self.competitor.pk, "notification.created", {"n": 1}, event_id=1)
                    hub.publish_event(self.competitor.pk, "notification.created", {"n": 2}, event_id=2)
                    self.assertTrue(slow.overflowed)
                finally:
                    hub.unsubscribe(slow)
        finally:
            hub.clear_for_tests()


class LiveChallengeAnnouncementTests(Phase2TestMixin, APITestCase):
    FLAG = "flag{live_announcement}"

    def setUp(self):
        self.university = self.make_university("KIUT", "Kampala International University in Tanzania")
        now = timezone.now()
        self.event = self.make_event(
            state=Event.State.ACTIVE,
            slug="live-announcement-event",
            starts_at=now - timedelta(hours=1),
            ends_at=now + timedelta(hours=5),
        )
        self.allocate(self.event, self.university, competitor_limit=25, guest_limit=0)
        self.solvers = [self._make_competitor(index) for index in range(10)]
        self.observer = self._make_competitor(10)
        self.challenge = Challenge.objects.create(
            event=self.event,
            title="Live Warmup",
            slug="live-warmup",
            description="Live announcement test challenge.",
            category=category_reference_for_event(self.event, "Web", create=True),
            difficulty="EASY",
            points_mode="FIXED",
            fixed_points=100,
            state=Challenge.State.PUBLISHED,
            flag_hash=challenge_services.hash_flag(challenge_services.normalize_flag(self.FLAG)),
        )

    def _make_competitor(self, index):
        email = f"live{index}@example.ac.tz"
        user = self.make_participant(
            email,
            category="COMPETITOR",
            university=self.university,
            registration_number=f"REG/LIVE{index}",
        )
        user.username = f"live{index}"
        user.save(update_fields=["username"])
        Registration.objects.create(
            event=self.event,
            user=user,
            university=self.university,
            audience="COMPETITOR",
            status=RegistrationStatus.APPROVED,
            registration_number=f"REG/LIVE{index}",
            registration_number_normalized=f"REG/LIVE{index}",
        )
        return user

    def _solve(self, user, flag=None):
        start_challenge_attempt(user, self.challenge)
        return submit_flag(user, challenge_id=self.challenge.pk, flag=flag or self.FLAG)

    def _live_notifications(self, user):
        return [
            item
            for item in Notification.objects.filter(user=user).order_by("id")
            if (item.data or {}).get("live_activity")
        ]

    def test_first_blood_normal_solves_milestones_duplicates_and_history(self):
        # Incorrect flag never produces a live announcement.
        start_challenge_attempt(self.solvers[0], self.challenge)
        wrong = submit_flag(self.solvers[0], challenge_id=self.challenge.pk, flag="flag{nope}")
        self.assertEqual(wrong["result"], "INCORRECT")
        self.assertEqual(self._live_notifications(self.observer), [])

        first = self._solve(self.solvers[0])
        self.assertTrue(first["first_blood"])
        observer_live = self._live_notifications(self.observer)
        self.assertEqual(len(observer_live), 1)
        self.assertEqual(observer_live[0].kind, Notification.Kind.FIRST_BLOOD_ANNOUNCEMENT)
        self.assertEqual(
            observer_live[0].message,
            "🔥 FIRST BLOOD! live0 just conquered Live Warmup!",
        )
        self.assertTrue(observer_live[0].data["live_activity"])
        self.assertEqual(observer_live[0].data["event_type"], "FIRST_BLOOD")

        # The winner keeps the existing First Blood confirmation notification.
        confirmations = Notification.objects.filter(
            user=self.solvers[0], kind=Notification.Kind.FIRST_BLOOD
        )
        self.assertEqual(confirmations.count(), 1)
        self.assertFalse((confirmations.first().data or {}).get("live_activity"))
        self.assertIn("first to solve Live Warmup", confirmations.first().message)

        # Repeating the correct flag is refused as already solved and creates no announcement.
        from common.exceptions import ApiError

        with self.assertRaises(ApiError) as duplicate_error:
            submit_flag(self.solvers[0], challenge_id=self.challenge.pk, flag=self.FLAG)
        self.assertEqual(duplicate_error.exception.code, "CHALLENGE_ALREADY_SOLVED")
        self.assertEqual(len(self._live_notifications(self.observer)), 1)
        self.assertEqual(len(self._live_notifications(self.solvers[1])), 1)

        # Second unique solver produces the shorter normal solve announcement.
        second = self._solve(self.solvers[1])
        self.assertFalse(second["first_blood"])
        observer_live = self._live_notifications(self.observer)
        self.assertEqual(len(observer_live), 2)
        self.assertEqual(observer_live[-1].kind, Notification.Kind.CHALLENGE_SOLVED)
        self.assertEqual(observer_live[-1].message, "live1 just solved Live Warmup!")

        # Third and fourth solvers add normal announcements only.
        self._solve(self.solvers[2])
        self._solve(self.solvers[3])
        milestone_five = [
            item for item in self._live_notifications(self.observer) if item.kind == Notification.Kind.SOLVE_MILESTONE
        ]
        self.assertEqual(milestone_five, [])

        # Fifth solver adds the five-solver milestone exactly once.
        self._solve(self.solvers[4])
        observer_live = self._live_notifications(self.observer)
        milestone_messages = [
            item.message for item in observer_live if item.kind == Notification.Kind.SOLVE_MILESTONE
        ]
        self.assertEqual(milestone_messages, ["5 competitors have now conquered Live Warmup!"])
        # Each live event has one row per recipient with a unique dedupe key.
        self.assertEqual(
            Notification.objects.filter(
                kind=Notification.Kind.SOLVE_MILESTONE, user=self.observer
            ).count(),
            1,
        )

        # Sixth through ninth solvers do not create another milestone.
        for index in range(5, 9):
            self._solve(self.solvers[index])
        milestone_messages = [
            item.message
            for item in self._live_notifications(self.observer)
            if item.kind == Notification.Kind.SOLVE_MILESTONE
        ]
        self.assertEqual(milestone_messages, ["5 competitors have now conquered Live Warmup!"])

        # Tenth solver adds the ten-solver milestone.
        self._solve(self.solvers[9])
        observer_live = self._live_notifications(self.observer)
        milestone_messages = [
            item.message for item in observer_live if item.kind == Notification.Kind.SOLVE_MILESTONE
        ]
        self.assertEqual(
            milestone_messages,
            [
                "5 competitors have now conquered Live Warmup!",
                "10 competitors have now conquered Live Warmup!",
            ],
        )
        # 10 unique solvers: 1 first blood + 9 normal solves + 2 milestones.
        self.assertEqual(len(observer_live), 12)
        self.assertEqual(self.challenge.__class__.objects.get(pk=self.challenge.pk).solve_count, 10)

        # History endpoint exposes the same announcements with read state intact.
        observer_client = self.participant_client(self.observer)
        history = observer_client.get("/api/v1/notifications/").json()
        live_history = [item for item in history["results"] if item["data"].get("live_activity")]
        self.assertEqual(len(live_history), 12)
        self.assertTrue(all(item["category"] == "CHALLENGES" for item in live_history))
        self.assertTrue(all(item["action_url"] == f"/challenges/{self.challenge.pk}" for item in live_history))
        self.assertEqual(history["unread_count"], 12)

    def test_stream_baseline_never_replays_old_announcements(self):
        self._solve(self.solvers[0])
        baseline = live_notifications.latest_notification_id(self.observer.pk)
        rows, last_id = live_notifications.live_notifications_after(self.observer.pk, baseline)
        self.assertEqual(rows, [])
        self.assertEqual(last_id, baseline)

        # A new solve after the baseline is delivered once.
        self._solve(self.solvers[1])
        rows, last_id = live_notifications.live_notifications_after(self.observer.pk, baseline)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].data["event_type"], "SOLVE")
        rows_again, next_id = live_notifications.live_notifications_after(self.observer.pk, last_id)
        self.assertEqual(rows_again, [])
        self.assertEqual(next_id, last_id)

        # The SSE endpoint starts from the latest id, so old rows are not replayed.
        observer_client = self.participant_client(self.observer)
        with self.settings(
            NOTIFICATION_STREAM_DURATION_SECONDS=0.03,
            NOTIFICATION_STREAM_HEARTBEAT_SECONDS=10,
            NOTIFICATION_STREAM_SESSION_CHECK_SECONDS=10,
        ):
            response = observer_client.get("/api/v1/notifications/stream/")
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response["Content-Type"].startswith("text/event-stream"))
            body = consume_streaming_response(response)
        events = parse_sse(body)
        self.assertIn("connection.ready", [event["event"] for event in events])
        self.assertNotIn("notification.created", [event["event"] for event in events])
        self.assertEqual(APIClient().get("/api/v1/notifications/stream/").status_code, 401)

        # A reconnect cursor replays the live challenge notification after the baseline.
        with self.settings(
            NOTIFICATION_STREAM_DURATION_SECONDS=0.03,
            NOTIFICATION_STREAM_HEARTBEAT_SECONDS=10,
            NOTIFICATION_STREAM_SESSION_CHECK_SECONDS=10,
        ):
            response = observer_client.get(
                "/api/v1/notifications/stream/", HTTP_LAST_EVENT_ID=str(baseline)
            )
            events = parse_sse(consume_streaming_response(response))
        created = [event for event in events if event["event"] == "notification.created"]
        self.assertEqual(len(created), 1)
        self.assertEqual(created[0]["data"]["notification"]["data"]["event_type"], "SOLVE")

    def test_unpublished_challenge_is_never_announced(self):
        draft = Challenge.objects.create(
            event=self.event,
            title="Draft Secret",
            slug="draft-secret",
            category=category_reference_for_event(self.event, "Web", create=True),
            difficulty="EASY",
            points_mode="FIXED",
            fixed_points=100,
            state=Challenge.State.DRAFT,
            flag_hash=challenge_services.hash_flag(challenge_services.normalize_flag(self.FLAG)),
        )
        with self.assertRaises(Exception):
            start_challenge_attempt(self.observer, draft)
            submit_flag(self.observer, challenge_id=draft.pk, flag=self.FLAG)
        self.assertEqual(Notification.objects.filter(message__contains="Draft Secret").count(), 0)
