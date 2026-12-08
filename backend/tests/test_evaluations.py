import unittest
from datetime import date
from unittest.mock import MagicMock, patch

from flask import Flask

import evaluations


class FakeCursor:
    def __init__(self, questions):
        self.questions = questions

    def execute(self, _sql, _params=None):
        pass

    def fetchall(self):
        return self.questions


class EvaluationAnswerValidationTests(unittest.TestCase):
    def setUp(self):
        self.cursor = FakeCursor([
            {"question_id": 1, "question_type": "rating", "is_required": 1},
            {"question_id": 2, "question_type": "yes_no", "is_required": 1},
            {"question_id": 3, "question_type": "short_answer", "is_required": 0},
            {"question_id": 4, "question_type": "long_answer", "is_required": 0},
        ])

    def test_accepts_supported_answer_types_and_not_applicable(self):
        answers, error = evaluations._validate_answers(
            self.cursor,
            9,
            {"1": "N/A", "2": "yes", "3": "Brief", "4": "Long response"},
            require_required=True,
        )

        self.assertIsNone(error)
        self.assertEqual(answers, [
            (1, None, "N/A"),
            (2, None, "yes"),
            (3, None, "Brief"),
            (4, None, "Long response"),
        ])

    def test_rejects_rating_outside_scale(self):
        answers, error = evaluations._validate_answers(self.cursor, 9, {"1": 6})

        self.assertIsNone(answers)
        self.assertIn("rating from 1 to 5", error)

    def test_rejects_fractional_rating(self):
        answers, error = evaluations._validate_answers(self.cursor, 9, {"1": 3.5})

        self.assertIsNone(answers)
        self.assertIn("rating from 1 to 5", error)

    def test_requires_required_questions_before_observer_signature(self):
        answers, error = evaluations._validate_answers(
            self.cursor,
            9,
            {"1": 4},
            require_required=True,
        )

        self.assertIsNone(answers)
        self.assertIn("required question 2", error)

    def test_rejects_question_from_another_template_version(self):
        answers, error = evaluations._validate_answers(self.cursor, 9, {"99": "value"})

        self.assertIsNone(answers)
        self.assertIn("does not belong", error)


class CancelObservationTests(unittest.TestCase):
    def setUp(self):
        app = Flask(__name__)
        app.register_blueprint(evaluations.evaluations_bp)
        self.client = app.test_client()
        self.row = {
            "observee_id": 12,
            "observer_id": 23,
            "status": "confirmed",
            "meeting_date": date(2026, 12, 4),
            "semester": "Fall 2026",
            "department": "CS",
            "course_number": "3305",
            "section_number": "001",
            "observee_name": "Observee",
            "observer_name": "Observer",
            "observer_email": "observer@example.com",
        }

    def _cancel(self):
        return self.client.post(
            "/api/meetings/7/cancel", headers={"Authorization": "Bearer test"}
        )

    @patch("evaluations.send_notification_email")
    @patch("evaluations.insert_notifications")
    @patch("evaluations.transaction")
    @patch("auth._roles_for", return_value=["Faculty"])
    @patch("auth._current_session", return_value={"session_id": 1, "user_id": 12})
    def test_cancel_notifies_assigned_observer_and_emails_after_transaction(
        self, _session, _roles, mock_transaction, mock_insert, mock_email
    ):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [{"meeting_id": 7}, self.row, None]
        cursor.rowcount = 1
        mock_transaction.return_value.__enter__.return_value = cursor
        def send_after_commit(*_args, **_kwargs):
            mock_transaction.return_value.__exit__.assert_called_once()
            return {"email_sent": True, "email_error": None}

        mock_email.side_effect = send_after_commit

        response = self._cancel()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["notificationSent"], True)
        self.assertEqual(response.get_json()["emailSent"], True)
        args = mock_insert.call_args.args
        self.assertEqual(args[0], cursor)
        self.assertEqual(args[1], [23])
        self.assertIn("Fall 2026", args[2])
        self.assertIn("Observee canceled", args[3])
        self.assertIn("CS 3305.001", args[3])
        self.assertIn("2026-12-04", args[3])
        self.assertEqual(args[4], 12)
        mock_email.assert_called_once_with(
            "observer@example.com", args[3], name="Observer"
        )
        mock_transaction.return_value.__exit__.assert_called_once()

    @patch("evaluations.send_notification_email")
    @patch("evaluations.insert_notifications")
    @patch("evaluations.transaction")
    @patch("auth._roles_for", return_value=["Faculty"])
    @patch("auth._current_session", return_value={"session_id": 1, "user_id": 12})
    def test_email_failure_keeps_successful_cancellation(
        self, _session, _roles, mock_transaction, mock_insert, mock_email
    ):
        cursor = MagicMock()
        cursor.fetchone.side_effect = [{"meeting_id": 7}, self.row, None]
        cursor.rowcount = 1
        mock_transaction.return_value.__enter__.return_value = cursor
        mock_email.return_value = {"email_sent": False, "email_error": "Email failed"}

        response = self._cancel()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.get_json()["emailError"], "Email failed")
        self.assertTrue(response.get_json()["notificationSent"])
        mock_insert.assert_called_once()

    @patch("evaluations.send_notification_email")
    @patch("evaluations.insert_notifications", side_effect=RuntimeError("insert failed"))
    @patch("api_helpers.pool")
    @patch("auth._roles_for", return_value=["Faculty"])
    @patch("auth._current_session", return_value={"session_id": 1, "user_id": 12})
    def test_notification_insert_failure_rolls_back_cancellation(
        self, _session, _roles, mock_pool, _mock_insert, mock_email
    ):
        connection = mock_pool.get_connection.return_value
        cursor = connection.cursor.return_value
        cursor.fetchone.side_effect = [{"meeting_id": 7}, self.row, None]
        cursor.rowcount = 1
        self.client.application.testing = True

        with self.assertRaisesRegex(RuntimeError, "insert failed"):
            self._cancel()

        connection.rollback.assert_called_once()
        connection.commit.assert_not_called()
        mock_email.assert_not_called()

    @patch("evaluations.send_notification_email")
    @patch("evaluations.insert_notifications")
    @patch("evaluations.transaction")
    @patch("auth._roles_for", return_value=["Faculty"])
    @patch("auth._current_session", return_value={"session_id": 1, "user_id": 12})
    def test_cancellation_rejections_do_not_send_notifications(
        self, _session, _roles, mock_transaction, mock_insert, mock_email
    ):
        for row, evaluation, expected in (
            ({**self.row, "observee_id": 99}, None, 404),
            ({**self.row, "status": "canceled"}, None, 409),
            (self.row, {"observer_signed_at": "2026-12-01"}, 409),
        ):
            with self.subTest(expected=expected, row=row, evaluation=evaluation):
                cursor = MagicMock()
                cursor.fetchone.side_effect = [{"meeting_id": 7}, row, evaluation]
                mock_transaction.return_value.__enter__.return_value = cursor
                response = self._cancel()
                self.assertEqual(response.status_code, expected)
                mock_insert.assert_not_called()
                mock_email.assert_not_called()


class EvaluationDeadlineTests(unittest.TestCase):
    def setUp(self):
        app = Flask(__name__)
        app.register_blueprint(evaluations.evaluations_bp)
        self.client = app.test_client()
        self.evaluation = {
            "evaluation_id": 9,
            "meeting_id": 7,
            "observer_id": 23,
            "observee_id": 12,
            "semester": "Fall 2026",
            "observer_signed_at": None,
            "observee_signed_at": None,
        }

    def test_all_evaluation_writes_are_blocked_after_the_observation_deadline(self):
        requests = (
            ("put", "/api/evaluations/9", 23, {"answers": {}}),
            (
                "post",
                "/api/evaluations/9/observer-signature",
                23,
                {"typedName": "Observer", "answers": {}},
            ),
            (
                "put",
                "/api/evaluations/9/observee-response",
                12,
                {"response": ""},
            ),
            (
                "post",
                "/api/evaluations/9/observee-signature",
                12,
                {"typedName": "Observee", "response": ""},
            ),
        )

        for method, path, user_id, body in requests:
            with self.subTest(method=method, path=path):
                with patch(
                    "auth._current_session",
                    return_value={"session_id": 1, "user_id": user_id},
                ), patch("auth._roles_for", return_value=["Faculty"]), patch(
                    "evaluations.transaction"
                ) as transaction, patch(
                    "evaluations._evaluation", return_value=self.evaluation
                ), patch(
                    "evaluations._observation_is_confirmed", return_value=True
                ), patch(
                    "evaluations.deadline_block", return_value=("deadline closed", 403)
                ) as deadline_block:
                    transaction.return_value.__enter__.return_value = MagicMock()
                    response = getattr(self.client, method)(
                        path,
                        json=body,
                        headers={"Authorization": "Bearer test"},
                    )

                self.assertEqual(response.status_code, 403)
                deadline_block.assert_called_once_with(
                    "complete_evaluation", "Fall 2026"
                )


if __name__ == "__main__":
    unittest.main()
