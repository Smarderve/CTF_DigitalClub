"""Notification event distribution and SSE formatting.

The current Render deployment runs one ASGI worker, so an in-process hub is
sufficient and avoids a new paid infrastructure dependency. Every connected
client still receives only its own events; notification rows remain the
authoritative record. If the deployment later uses multiple workers or
instances, this hub is the single place to replace with a shared broker.
"""

import json
import queue
import threading
from dataclasses import dataclass

from django.conf import settings


@dataclass(frozen=True)
class StreamEvent:
    event: str
    data: dict
    event_id: int | None = None


class StreamSubscription:
    def __init__(self, user_id: int):
        self.user_id = user_id
        self.queue: queue.Queue[StreamEvent] = queue.Queue(
            maxsize=max(1, int(getattr(settings, "NOTIFICATION_STREAM_QUEUE_SIZE", 128)))
        )
        self.overflowed = False
        self.closed = False


class NotificationEventHub:
    """Thread-safe, per-user in-process fan-out for SSE connections."""

    def __init__(self):
        self._lock = threading.Lock()
        self._subscriptions: dict[int, set[StreamSubscription]] = {}
        self._total = 0

    def subscribe(
        self,
        user_id: int,
        *,
        max_per_user: int | None = None,
        max_total: int | None = None,
    ) -> StreamSubscription | None:
        if max_per_user is None:
            max_per_user = int(getattr(settings, "NOTIFICATION_STREAM_MAX_CONNECTIONS_PER_USER", 4))
        if max_total is None:
            max_total = int(getattr(settings, "NOTIFICATION_STREAM_MAX_CONNECTIONS", 500))
        with self._lock:
            current = self._subscriptions.get(user_id, set())
            if len(current) >= max(1, max_per_user):
                return None
            if self._total >= max(1, max_total):
                return None
            subscription = StreamSubscription(user_id)
            self._subscriptions.setdefault(user_id, set()).add(subscription)
            self._total += 1
            return subscription

    def unsubscribe(self, subscription: StreamSubscription) -> None:
        with self._lock:
            subscription.closed = True
            current = self._subscriptions.get(subscription.user_id)
            if current and subscription in current:
                current.remove(subscription)
                self._total = max(0, self._total - 1)
                if not current:
                    self._subscriptions.pop(subscription.user_id, None)

    def has_subscribers(self, user_id: int) -> bool:
        with self._lock:
            return bool(self._subscriptions.get(user_id))

    def subscriber_count(self, user_id: int | None = None) -> int:
        with self._lock:
            if user_id is None:
                return self._total
            return len(self._subscriptions.get(user_id, set()))

    def publish(self, user_id: int, event: StreamEvent) -> int:
        delivered = 0
        with self._lock:
            subscriptions = list(self._subscriptions.get(user_id, set()))
        for subscription in subscriptions:
            if subscription.closed:
                continue
            try:
                subscription.queue.put_nowait(event)
                delivered += 1
            except queue.Full:
                subscription.overflowed = True
        return delivered

    def publish_event(
        self,
        user_id: int,
        event: str,
        data: dict,
        *,
        event_id: int | None = None,
    ) -> int:
        return self.publish(user_id, StreamEvent(event=event, data=data, event_id=event_id))

    def clear_for_tests(self) -> None:
        with self._lock:
            for subscriptions in self._subscriptions.values():
                for subscription in subscriptions:
                    subscription.closed = True
            self._subscriptions.clear()
            self._total = 0


hub = NotificationEventHub()


def format_sse(event: str, data: dict, *, event_id: int | None = None) -> str:
    lines = []
    if event_id is not None:
        lines.append(f"id: {event_id}")
    lines.append(f"event: {event}")
    lines.append("data: " + json.dumps(data, separators=(",", ":"), default=str))
    return "\n".join(lines) + "\n\n"
