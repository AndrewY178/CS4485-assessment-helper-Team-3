import unittest
from unittest.mock import patch

import templates


def version(number, semester):
    return {"version_id": number, "version_number": number, "effective_semester": semester}


class FakeCursor:
    def __init__(self, rows):
        self.rows = rows

    def execute(self, *args):
        pass

    def fetchall(self):
        return self.rows


def pick(rows, semester):
    def own_latest(cursor, wanted):
        matches = [row for row in rows if row["effective_semester"] == wanted]
        return max(matches, key=lambda row: row["version_number"]) if matches else None

    with patch.object(templates, "_latest_version", side_effect=own_latest):
        chosen = templates.version_for_semester(FakeCursor(rows), semester)
    return chosen and chosen["version_id"]


class TemplateFallbackTests(unittest.TestCase):
    def test_uses_the_semesters_own_latest_version(self):
        rows = [version(1, "Fall 2025"), version(2, "Fall 2026"), version(3, "Fall 2026")]
        self.assertEqual(pick(rows, "Fall 2026"), 3)

    def test_falls_back_to_the_most_recent_earlier_semester(self):
        # version 3 was saved last but belongs to an older semester than version 2
        rows = [version(1, "Fall 2025"), version(2, "Spring 2026"), version(3, "Fall 2025")]
        self.assertEqual(pick(rows, "Fall 2026"), 2)

    def test_never_borrows_from_a_later_semester(self):
        self.assertIsNone(pick([version(1, "Spring 2027")], "Fall 2026"))


if __name__ == "__main__":
    unittest.main()
