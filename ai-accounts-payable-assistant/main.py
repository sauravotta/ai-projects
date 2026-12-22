"""Local accounts-payable review CLI; decisions never execute payments."""

import argparse
import json
import sqlite3
import sys
from pathlib import Path

from assistant import check_invoices, explain_with_ai

ROOT = Path(__file__).resolve().parent


def connect(path):
    db = sqlite3.connect(path)
    db.execute("""
        CREATE TABLE IF NOT EXISTS reviews (
            id INTEGER PRIMARY KEY,
            invoice_number TEXT NOT NULL,
            snapshot TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            reviewer TEXT,
            reason TEXT,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            decided_at TEXT
        )
    """)
    db.commit()
    return db


def create_reviews(db, results):
    with db:
        ids = []
        for result in results:
            cursor = db.execute(
                "INSERT INTO reviews (invoice_number, snapshot) VALUES (?, ?)",
                (result["invoice"]["invoice_number"], json.dumps(result)),
            )
            ids.append(cursor.lastrowid)
    return ids


def decide(db, review_id, decision, reviewer, reason):
    if decision not in ("approve", "reject"):
        raise ValueError("Decision must be approve or reject")
    if not reviewer.strip() or not reason.strip():
        raise ValueError("Reviewer and reason must be non-empty")
    with db:
        cursor = db.execute(
            """UPDATE reviews SET status = ?, reviewer = ?, reason = ?,
               decided_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'pending'""",
            (decision + "d" if decision == "approve" else "rejected",
             reviewer.strip(), reason.strip(), review_id),
        )
        if cursor.rowcount != 1:
            raise ValueError("Review does not exist or has already been decided")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=ROOT / "reviews.sqlite3",
                        help="SQLite database path (default: reviews.sqlite3 in project folder)")
    commands = parser.add_subparsers(dest="command", required=True)
    run = commands.add_parser("run", help="Check all invoices in a JSON input file")
    run.add_argument("--input", type=Path, default=ROOT / "data" / "sample.json")
    run.add_argument("--ai", action="store_true", help="Request AI explanations from OpenRouter")
    run.add_argument("--model", default="openrouter/free")
    commands.add_parser("list", help="List persisted reviews")
    show = commands.add_parser("show", help="Show a review and its evidence")
    show.add_argument("id", type=int)
    review = commands.add_parser("decide", help="Record a human decision, without making a payment")
    review.add_argument("id", type=int)
    review.add_argument("decision", choices=("approve", "reject"))
    review.add_argument("--reviewer", required=True)
    review.add_argument("--reason", required=True)
    args = parser.parse_args(argv)
    try:
        if args.command == "run":
            with args.input.open(encoding="utf-8") as file:
                results = check_invoices(json.load(file))
            if args.ai:
                for result in results:
                    result["ai_explanation"] = explain_with_ai(result, args.model)
            with connect(args.db) as db:
                ids = create_reviews(db, results)
            for review_id, result in zip(ids, results):
                codes = ", ".join(item["code"] for item in result["findings"])
                print(f"Review {review_id}: {result['invoice']['invoice_number']} | pending | {codes}")
            print("All reviews require a human decision. No payments are made.")
        elif args.command == "list":
            with connect(args.db) as db:
                rows = db.execute(
                    "SELECT id, invoice_number, status, created_at FROM reviews ORDER BY id"
                ).fetchall()
            if not rows:
                print("No reviews yet. Run `python main.py run`.")
            for row in rows:
                print(f"Review {row[0]}: {row[1]} | {row[2]} | {row[3]} UTC")
        elif args.command == "show":
            with connect(args.db) as db:
                db.row_factory = sqlite3.Row
                row = db.execute("SELECT * FROM reviews WHERE id = ?", (args.id,)).fetchone()
            if row is None:
                raise ValueError(f"Review {args.id} not found")
            output = dict(row)
            output["snapshot"] = json.loads(output["snapshot"])
            print(json.dumps(output, indent=2))
        else:
            with connect(args.db) as db:
                decide(db, args.id, args.decision, args.reviewer, args.reason)
            print(f"Review {args.id} decision recorded. No payment was made.")
    except (ValueError, OSError, sqlite3.Error) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
