import copy
import io
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from assistant import check_invoices, explain_with_ai
from main import connect, create_reviews, decide

ROOT = Path(__file__).resolve().parents[1]


class AccountsPayableTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((ROOT / "data" / "sample.json").read_text())

    def test_sample_findings_and_sources(self):
        results = check_invoices(self.data)
        codes = [[finding["code"] for finding in result["findings"]] for result in results]
        self.assertEqual(codes, [
            ["matched"], ["unit_price_mismatch"], ["possible_duplicate"],
            ["possible_duplicate"], ["missing_po"],
        ])
        self.assertEqual(results[1]["findings"][0]["sources"], [
            "invoices[1].lines[0].unit_price",
            "purchase_orders[1].lines[0].unit_price",
        ])

    def test_total_and_line_discrepancies(self):
        data = copy.deepcopy(self.data)
        invoice = data["invoices"][0]
        invoice["total"] = "999.00"
        invoice["lines"][0]["quantity"] = 11
        invoice["lines"][1]["sku"] = "OTHER"
        codes = {f["code"] for f in check_invoices(data)[0]["findings"]}
        self.assertEqual(codes, {"total_mismatch", "quantity_mismatch", "unknown_sku", "missing_sku"})

    def test_invalid_inputs_are_rejected(self):
        data = copy.deepcopy(self.data)
        data["invoices"][0]["lines"][0]["unit_price"] = "NaN"
        with self.assertRaisesRegex(ValueError, "unit_price"):
            check_invoices(data)
        data = copy.deepcopy(self.data)
        data["purchase_orders"].append(copy.deepcopy(data["purchase_orders"][0]))
        with self.assertRaisesRegex(ValueError, "Duplicate purchase order"):
            check_invoices(data)

    def test_human_decision_is_persisted_and_cannot_be_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "reviews.sqlite3"
            with connect(path) as db:
                review_id = create_reviews(db, check_invoices(self.data))[1]
                with self.assertRaisesRegex(ValueError, "non-empty"):
                    decide(db, review_id, "approve", " ", "checked")
                decide(db, review_id, "reject", "Reviewer", "Price differs")
                with self.assertRaisesRegex(ValueError, "already been decided"):
                    decide(db, review_id, "approve", "Reviewer", "retry")
            with connect(path) as db:
                row = db.execute("SELECT status, reviewer, reason, decided_at FROM reviews WHERE id = ?",
                                 (review_id,)).fetchone()
                self.assertEqual(row[:3], ("rejected", "Reviewer", "Price differs"))
                self.assertIsNotNone(row[3])

    def test_ai_response_validation(self):
        result = check_invoices(self.data)[1]
        answer = {"summary": "Price differs.", "next_step": "Check the PO.", "citations": ["F1"]}

        def response(value):
            body = {"choices": [{"message": {"content": json.dumps(value)}}]}
            return io.BytesIO(json.dumps(body).encode())

        with patch.dict(os.environ, {"OPENROUTER_API_KEY": "test-key"}):
            with patch("assistant.urllib.request.urlopen", return_value=response(answer)):
                self.assertEqual(explain_with_ai(result, "test-model")["citations"], ["F1"])
            answer["citations"] = ["F99"]
            with patch("assistant.urllib.request.urlopen", return_value=response(answer)):
                with self.assertRaisesRegex(ValueError, "valid finding citations"):
                    explain_with_ai(result, "test-model")
        with patch.dict(os.environ, {}, clear=True):
            with self.assertRaisesRegex(ValueError, "OPENROUTER_API_KEY"):
                explain_with_ai(result, "test-model")

    def test_cli_run_show_approve_and_restart(self):
        with tempfile.TemporaryDirectory() as directory:
            db = str(Path(directory) / "reviews.sqlite3")

            def cli(*args):
                return subprocess.run(
                    [sys.executable, str(ROOT / "main.py"), "--db", db, *args],
                    text=True, capture_output=True, check=True,
                ).stdout

            output = cli("run")
            self.assertIn("Review 2: INV-002 | pending | unit_price_mismatch", output)
            self.assertIn("possible_duplicate", output)
            self.assertIn("missing_po", output)
            shown = json.loads(cli("show", "1"))
            self.assertEqual(shown["status"], "pending")
            self.assertEqual(shown["snapshot"]["findings"][0]["code"], "matched")
            self.assertIn("No payment was made", cli(
                "decide", "1", "approve", "--reviewer", "Sam", "--reason", "Checked PO"))
            self.assertEqual(json.loads(cli("show", "1"))["status"], "approved")
            self.assertIn("Review 1: INV-001 | approved", cli("list"))


if __name__ == "__main__":
    unittest.main()
