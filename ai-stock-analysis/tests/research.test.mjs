import test from "node:test";
import assert from "node:assert/strict";
import { parseWeekly, updateResearch } from "../src/lib/research.ts";

const latestDate = "2026-11-25";
const now = new Date("2026-11-25T22:00:00.000Z");

function history(symbol) {
  const bars = {};
  const date = new Date(`${latestDate}T00:00:00Z`);
  for (let i = 0; i < 540; i++) {
    const day = new Date(date.getTime() - i * 7 * 86400000).toISOString().slice(0, 10);
    const adjusted = i === 0 ? 80 : i === 1 ? 100 : 50;
    bars[day] = { "4. close": String(adjusted), "5. adjusted close": String(adjusted) };
  }
  return { "Meta Data": { "2. Symbol": symbol, "3. Last Refreshed": latestDate }, "Weekly Adjusted Time Series": bars };
}

test("derives adjusted weekly drawdown and 5/10 year historical returns", () => {
  const candidate = parseWeekly(history("IBM"), "IBM");
  assert.equal(candidate.weeks, 52);
  assert.ok(Math.abs(candidate.dip - 20) < 1e-9);
  assert.ok(Math.abs(candidate.fiveYear - 60) < 1e-9);
  assert.ok(Math.abs(candidate.tenYear - 60) < 1e-9);
  assert.throws(() => parseWeekly(history("IBM"), "MSFT"), /wrong symbol/);
  assert.throws(() => parseWeekly({ Information: "rate limited" }, "IBM"));
});

test("records a single after-close pick for the same current trading date", () => {
  const ibm = parseWeekly(history("IBM"), "IBM");
  const msft = { ...parseWeekly(history("MSFT"), "MSFT"), dip: 10 };
  assert.equal(updateResearch(null, [ibm, msft], new Date("2026-11-25T20:00:00.000Z")).picks.length, 0);
  const result = updateResearch(null, [ibm, msft], now);
  assert.equal(result.picks.length, 1);
  assert.equal(result.picks[0].symbol, "IBM");
  assert.equal(updateResearch(result, [{ ...ibm, dip: 1 }, msft], now).picks[0].symbol, "IBM");
  assert.equal(updateResearch(null, [ibm, { ...msft, date: "2026-11-24" }], now).picks.length, 0);
  assert.equal(updateResearch(null, [ibm, { ...msft, weeks: 51 }], now).picks.length, 0);
  assert.throws(() => updateResearch(result, [{ ...ibm, date: "2026-11-24" }, msft], now), /older/);
});
