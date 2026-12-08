import unittest
from unittest.mock import patch

from app import app


class LegacyRouteAuthorizationTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    @patch("auth._current_session", return_value=None)
    def test_legacy_read_and_write_routes_reject_anonymous_requests(self, _session):
        requests = (
            ("get", "/api/observees"),
            ("get", "/api/observers?observee_id=7&signup_semester=Fall%202026"),
            ("get", "/api/observers/accepted?observee_id=7&signup_semester=Fall%202026"),
            ("post", "/api/observers?observee_id=7&signup_semester=Fall%202026"),
            ("post", "/api/observers/generate?signup_semester=Fall%202026"),
            ("post", "/api/meeting?observee_id=7&signup_semester=Fall%202026"),
        )

        for method, path in requests:
            with self.subTest(method=method, path=path):
                response = getattr(self.client, method)(path)
                self.assertEqual(response.status_code, 401)

    @patch("auth._roles_for", return_value=["Faculty"])
    @patch("auth._current_session", return_value={"session_id": 1, "user_id": 7})
    def test_observer_generation_and_meeting_creation_require_ac_role(
        self, _session, _roles
    ):
        requests = (
            ("post", "/api/observers?observee_id=7&signup_semester=Fall%202026"),
            ("post", "/api/observers/generate?signup_semester=Fall%202026"),
            ("post", "/api/meeting?observee_id=7&signup_semester=Fall%202026"),
        )

        for method, path in requests:
            with self.subTest(method=method, path=path):
                response = getattr(self.client, method)(path)
                self.assertEqual(response.status_code, 403)


if __name__ == "__main__":
    unittest.main()