import test from "node:test";
import assert from "node:assert/strict";
import { extractSecResearch, SecClient } from "../src/agent/sec.ts";

function filings(records) {
  const entries = { units: { USD: records } };
  return { facts: { "us-gaap": {
    RevenueFromContractWithCustomerExcludingAssessedTax: entries,
    NetIncomeLoss: entries,
    NetCashProvidedByUsedInOperatingActivities: entries,
  } } };
}

test("uses annual filings known as of the research date, including amendments", () => {
  const base = { start: "2024-01-01", end: "2024-12-31", form: "10-K" };
  const records = [
    { ...base, filed: "2025-02-01", val: 10 },
    { ...base, filed: "2025-03-01", val: 12, form: "10-K/A" },
    { start: "2025-01-01", end: "2025-12-31", form: "10-K", filed: "2026-02-01", val: 20 },
    { start: "2025-01-01", end: "2025-03-31", form: "10-Q", filed: "2025-05-01", val: 999 },
  ];
  const result = extractSecResearch(filings(records), "2025-12-31");
  assert.equal(result.revenue.value, 12);
  assert.equal(result.revenue.filed, "2025-03-01");
  assert.equal(result.operatingCashFlow.value, 12);
  assert.equal(extractSecResearch({ facts: {} }, "2025-12-31"), null);
  assert.equal(extractSecResearch(filings(records.slice(0, 1)), "2026-11-01"), null);
  assert.equal(extractSecResearch(filings(records.slice(0, 1)), "2025-02-01"), null);
});

test("requires SEC contact and surfaces provider failures", async () => {
  assert.throws(() => new SecClient(""), /SEC_USER_AGENT/);
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response(null, { status: 429 });
  try {
    await assert.rejects(new SecClient("example research contact@example.com").research(["ABC"], "2025-12-31"), /HTTP 429/);
  } finally {
    globalThis.fetch = original;
  }
});

test("extracts a comparable previous year using only filings known before the research date", () => {
  const records = [
    { start: "2024-01-01", end: "2024-12-31", form: "10-K", filed: "2025-02-01", val: 120 },
    { start: "2023-01-01", end: "2023-12-31", form: "10-K", filed: "2024-02-01", val: 100 },
    { start: "2023-01-01", end: "2023-12-31", form: "10-K/A", filed: "2025-03-01", val: 110 },
    { start: "2023-01-01", end: "2023-12-31", form: "10-K/A", filed: "2025-07-01", val: 999 },
  ];
  const result = extractSecResearch(filings(records), "2025-06-01");
  assert.equal(result.revenue.value, 120);
  assert.equal(result.previousRevenue.value, 110);
  assert.equal(result.previousOperatingCashFlow.periodEnd, "2023-12-31");
  assert.equal(extractSecResearch(filings(records.slice(0, 1)), "2025-06-01").previousRevenue, null);
});
