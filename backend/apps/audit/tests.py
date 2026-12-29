from django.test import RequestFactory, SimpleTestCase, override_settings

from apps.audit import services
from apps.audit.models import AuditLog


class AuditClientIpTests(SimpleTestCase):
    def setUp(self):
        self.factory = RequestFactory()

    @override_settings(TRUST_X_FORWARDED_FOR=False)
    def test_forwarded_for_is_ignored_by_default(self):
        request = self.factory.get(
            "/",
            REMOTE_ADDR="203.0.113.5",
            HTTP_X_FORWARDED_FOR="198.51.100.1",
        )
        self.assertEqual(services.client_ip(request), "203.0.113.5")

    @override_settings(TRUST_X_FORWARDED_FOR=True)
    def test_trusted_proxy_uses_rightmost_valid_address(self):
        request = self.factory.get(
            "/",
            REMOTE_ADDR="10.0.0.2",
            HTTP_X_FORWARDED_FOR="198.51.100.1, 203.0.113.9, not-an-ip",
        )
        # The proxy-added rightmost valid address wins; spoofed left entries do not.
        self.assertEqual(services.client_ip(request), "203.0.113.9")

    @override_settings(TRUST_X_FORWARDED_FOR=True)
    def test_trusted_proxy_falls_back_to_remote_addr_when_header_invalid(self):
        request = self.factory.get(
            "/",
            REMOTE_ADDR="10.0.0.2",
            HTTP_X_FORWARDED_FOR="garbage",
        )
        self.assertEqual(services.client_ip(request), "10.0.0.2")


class AuditScrubTests(SimpleTestCase):
    def test_scrub_removes_nested_secret_keys_case_insensitively(self):
        payload = {
            "username": "shadow",
            "Password": "secret",
            "nested": {
                "authorization": "Bearer abc",
                "cookie": "sessionid=abc",
                "inner": [{"recovery_code": "abc", "safe": "kept"}, {"token": "drop"}],
            },
            "list": [{"secret_key": "drop", "value": 1}],
        }
        scrubbed = services._scrub(payload)
        self.assertEqual(
            scrubbed,
            {
                "username": "shadow",
                "nested": {"inner": [{"safe": "kept"}, {}]},
                "list": [{"value": 1}],
            },
        )

    def test_scrub_keeps_boolean_and_numeric_values(self):
        self.assertEqual(services._scrub({"ok": True, "count": 2, "none": None}), {"ok": True, "count": 2, "none": None})
