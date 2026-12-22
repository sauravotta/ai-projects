# Accounts payable review assistant

A local demo that checks fictional invoices against purchase orders, highlights exceptions with source references, and records human decisions. An optional AI agent explains the findings; **it never makes the decision or pays an invoice**.

## Business value

Accounts payable teams spend time comparing invoice details with purchase orders and investigating exceptions. This assistant can bring discrepancies and their supporting fields together for a reviewer. Potential outcomes include less manual lookup, faster exception handling, and fewer duplicate or incorrect invoices proceeding unnoticed.

These are hypotheses, not measured savings. For a real pilot, compare against a manual baseline: median review time per invoice, exception detection precision/recall on labeled invoices, duplicate invoices caught, and reviewer override rate. Also measure model cost and the time spent correcting its explanations.

## How it works

1. A deterministic matching agent checks each invoice's total against its line calculations, detects repeated vendor/invoice numbers within the input, and matches vendor, currency, SKU, quantity, and unit price against the referenced purchase order.
2. The optional OpenRouter agent receives the invoice, matching PO, and findings, then returns an explanation, suggested next step, and citations to finding IDs. Each finding points back to zero-based JSON locations such as `invoices[1].lines[0].unit_price`.
3. Each result becomes a **pending** review in local SQLite. A person inspects the full snapshot and records an approval or rejection with their name and reason. Decisions persist across restarts and cannot be overwritten by this CLI.

The checks are deliberately exact: partial invoices, discounts, tax, shipping, multiple lines with the same SKU, and tolerances are not modeled. A mismatch is an exception to investigate, not proof of an error. Duplicate detection is limited to the current input file; it does not search earlier runs or an ERP. Matching is **two-way**, not a three-way match against goods receipts. Even a clean match still requires review. Approval records a simulated decision only; no ERP, email, bank, or payment service is contacted.

## Run locally

Requires Python 3.10+ and no third-party packages. From the repository root:

```bash
cd ai-accounts-payable-assistant
python3 main.py run
python3 main.py list
python3 main.py show 2
python3 main.py decide 2 reject --reviewer "Alex" --reason "Unit price differs from the purchase order"
python3 main.py show 2
```

The fixture produces five pending reviews: one match, one price mismatch, two possible duplicates, and one missing PO. Review IDs start at 1 in a fresh database; use the IDs printed by `run` if your database already contains reviews. `show` prints the invoice and PO snapshot, findings, sources, optional AI response, and decision. To record a different decision, use an undecided review ID and `approve` or `reject`. Approving an exception is permitted in this demo, but always requires a reason.

The database is `reviews.sqlite3` in this folder and is gitignored. Every `run` creates new review records; it does not replace existing ones. To use a different local database, put `--db PATH` **before** the command:

```bash
python3 main.py --db /tmp/ap-demo.sqlite3 run
```

Use your own **non-sensitive** JSON input with `python3 main.py run --input path/to/file.json`; follow the structure of [data/sample.json](data/sample.json). Amounts are non-negative decimal strings with at most two fractional digits, quantities are positive integers, SKUs must be unique within each document, and each PO number must be unique. Invalid input fails instead of producing a review.

## Optional AI agent

Offline mode above does not use a model or network. For an actual AI-generated explanation, set an OpenRouter API key in your shell and run:

```bash
export OPENROUTER_API_KEY="your-key"
python3 main.py run --ai --model openrouter/free
python3 main.py list
python3 main.py show <review-id>
```

Replace `<review-id>` with a number printed by `run` (do not type the angle brackets). Keep the key out of source control and shell history; use your shell's secure credential mechanism when available. Model availability, pricing, rate limits, and output quality can change; confirm the selected model's terms and cost. One request is made per invoice. The input invoice, matched PO, and findings are sent to OpenRouter and its selected provider, so use only fictional or approved data. This assistant does not upload data in offline mode.

The model must return nonempty text and cite existing finding IDs. Citation existence is checked, **not** whether its claims follow from the evidence; generated text is untrusted and may be incorrect or influenced by document content. If any call fails or returns invalid output, the entire run fails before reviews are saved; there is no silent fallback to offline mode. AI output cannot change the matching findings or review status.

## Tests

```bash
python3 -m unittest discover -s tests -v
```

Tests use temporary databases and mocked AI responses; they need no key or network. They cover sample exceptions, invalid input, evidence paths, human review persistence, AI citation validation, and the CLI workflow.

## Limitations

This is a portfolio demonstration, not production accounting software. It has no document OCR, ERP integration, authentication, authorization, encrypted storage, separation of duties, immutable audit log, accounting-period controls, payment execution, or multi-user deployment. Names are self-asserted and the local database can be modified directly. Model output and document content can be sensitive; protect local files and do not expose this demo to untrusted users. Before a production pilot, add representative labeled evaluations, security and access controls, richer matching rules, duplicate checks against the system of record, and a reviewed integration design.
