import test from "node:test";
import assert from "node:assert/strict";
import { scoreBars, addLongHistory, addQualityMetrics, rankDailyCandidates, rankLongTermDips, validatePicks, lastClosedSession, isTradingPlanReady } from "../src/agent/strategy.ts";

function bars(count, end) {
  const date = new Date(`${end}T05:00:00Z`);
  return Array.from({ length: count }, (_, i) => ({
    t: new Date(date.getTime() - (count - i - 1) * 86400000).toISOString(),
    c: i === count - 1 ? 80 : 100, h: 100, v: 30000,
  }));
}

test("screens only sufficiently liquid, current histories", () => {
  const history = bars(200, "2026-11-25");
  const candidate = scoreBars("AAPL", history, "2026-11-25");
  assert.ok(candidate);
  assert.ok(Math.abs(candidate.dip - 20) < 1e-8);
  assert.equal(scoreBars("AAPL", history, "2026-11-26"), null);
  assert.equal(scoreBars("AAPL", history.slice(-100), "2026-11-25"), null);
  assert.equal(scoreBars("AAPL", history.map((bar) => ({ ...bar, v: 0 })), "2026-11-25"), null);
});

test("requires actual five and ten year coverage for historical returns", () => {
  const candidate = scoreBars("AAPL", bars(200, "2026-11-25"), "2026-11-25");
  assert.ok(candidate);
  const history = [
    { t: "2020-11-25T05:00:00.000Z", c: 40, h: 40, v: 30000 },
    { t: "2026-11-25T05:00:00.000Z", c: 80, h: 80, v: 30000 },
  ];
  assert.equal(addLongHistory(candidate, history).fiveYear, null);
  history.unshift({ t: "2021-11-24T05:00:00.000Z", c: 50, h: 50, v: 30000 });
  assert.ok(Math.abs(addLongHistory(candidate, history).fiveYear - 60) < 1e-8);
  assert.equal(addLongHistory(candidate, history).tenYear, null);
  assert.throws(() => addLongHistory(candidate, history.slice(0, -1)), /stale/);
});

test("rejects AI picks outside shortlist, duplicates, or missing picks", () => {
  const symbols = ["A", "B", "C", "D", "E"];
  const candidates = symbols.map((symbol) => ({ symbol }));
  const picks = symbols.map((symbol) => ({ symbol, reason: "Historical prices suggest risk." }));
  assert.equal(validatePicks({ daily: picks, dips: [] }, candidates, candidates).daily.length, 5);
  assert.throws(() => validatePicks({ daily: [...picks.slice(0, 4), picks[0]], dips: [] }, candidates, candidates));
  assert.throws(() => validatePicks({ daily: picks, dips: [{ ...picks[4], symbol: "BAD" }] }, candidates, candidates));
  assert.throws(() => validatePicks({ daily: picks.slice(0, 4), dips: [] }, candidates, candidates));
});

test("waits for market close buffer and only trades on a later open day", () => {
  const calendar = [{ date: "2026-11-24", close: "16:00" }, { date: "2026-11-25", close: "13:00" }];
  assert.equal(lastClosedSession(calendar, "2026-11-25", "13:29"), "2026-11-24");
  assert.equal(lastClosedSession(calendar, "2026-11-25", "13:30"), "2026-11-25");
  assert.equal(isTradingPlanReady("2026-11-25", "2026-11-25", true), false);
  assert.equal(isTradingPlanReady("2026-11-25", "2026-11-27", false), false);
  assert.equal(isTradingPlanReady("2026-11-25", "2026-11-27", true), true);
});

test("prioritizes long-term filing checks before dip size and handles missing facts", () => {
  const fact = (value) => ({ value, periodEnd: "2025-12-31", filed: "2026-02-01", form: "10-K" });
  const candidate = (symbol, dip, revenue, previousRevenue, income, cashFlow) => ({
    symbol, dip, sec: {
      revenue: revenue === null ? null : fact(revenue),
      previousRevenue: previousRevenue === null ? null : fact(previousRevenue),
      netIncome: income === null ? null : fact(income),
      operatingCashFlow: cashFlow === null ? null : fact(cashFlow),
    },
  });
  const candidates = [
    candidate("LARGEST", 80, 90, 100, -10, -5),
    candidate("HEALTHIER", 20, 110, 100, 10, 5),
    candidate("UNKNOWN", 70, 90, null, 10, null),
    candidate("TIE", 30, 120, 100, 10, 5),
  ];
  assert.deepEqual(rankLongTermDips(candidates).map(({ symbol }) => symbol), ["TIE", "HEALTHIER", "UNKNOWN", "LARGEST"]);
  assert.deepEqual(candidates.map(({ symbol }) => symbol), ["LARGEST", "HEALTHIER", "UNKNOWN", "TIE"]);
});

test("derives comparable valuation and cash-flow metrics from SEC and IEX evidence", () => {
  const fact = (value) => ({ value, periodEnd: "2025-12-31", filed: "2026-02-01", form: "10-K" });
  const candidate = {
    symbol: "ABC", close: 50, date: "2026-11-25", dip: 25, momentum: -10,
    volume: 100000, fiveYear: 10, tenYear: null,
    sec: {
      revenue: fact(1000), previousRevenue: fact(800), netIncome: fact(200),
      operatingCashFlow: fact(250), capitalExpenditures: fact(50),
      sharesOutstanding: fact(100), stockholdersEquity: fact(500), longTermDebt: fact(100),
    },
  };
  const result = addQualityMetrics(candidate).quality;
  assert.equal(result.marketCap, 5000);
  assert.equal(result.trailingPe, 25);
  assert.equal(result.revenueGrowth, 25);
  assert.equal(result.netMargin, 20);
  assert.equal(result.freeCashFlow, 200);
  assert.equal(result.fcfYield, 4);
  assert.equal(result.debtToEquity, 0.2);
  assert.equal(result.peerCount, 0);
});

test("requires complete sourced dip research and enforces entry-point evidence", () => {
  const candidates = ["A", "B", "C", "D", "E"].map((symbol) => ({
    symbol, sec: { sourceUrl: `https://example.com/${symbol}`, filingUrls: [], industry: "Software" },
    news: [], quality: { score: 40, trailingPe: 30, peerMedianPe: 20, peerCount: 3 },
  }));
  const daily = candidates.map(({ symbol }) => ({ symbol, reason: "Momentum evidence." }));
  const dip = {
    symbol: "A", reason: "A conservative research candidate.", status: "watchlist",
    dipReason: "Not established from the available SEC and price evidence.",
    thesis: "Profitable but requires more research.", growthDrivers: "Revenue grew in the supplied filing.",
    entryPlan: "Wait for valuation evidence; stage only after re-review.", risks: "Peer valuation is lower.",
    sources: ["https://example.com/A"],
  };
  assert.equal(validatePicks({ daily, dips: [dip] }, candidates, candidates).dips.length, 1);
  assert.throws(() => validatePicks({
    daily, dips: [{ ...dip, status: "entry_candidate" }],
  }, candidates, candidates), /entry point without meeting/);
  assert.throws(() => validatePicks({
    daily, dips: [{ ...dip, sources: ["https://not-allowed.example/"] }],
  }, candidates, candidates), /unsupported research source/);
});

test("daily ranking excludes loss-making and unstable trend candidates", () => {
  const fact = (value) => ({ value, periodEnd: "2025-12-31", filed: "2026-02-01", form: "10-K" });
  const make = (symbol, income, cashFlow, volatility, oneMonth, above) => ({
    symbol, close: 100, date: "2026-11-25", dip: 10, momentum: 20, oneMonth,
    volatility, above20DayAverage: above, dailyScore: null, volume: 200000,
    fiveYear: 10, tenYear: null,
    sec: {
      revenue: fact(1000), previousRevenue: fact(900), netIncome: fact(income),
      operatingCashFlow: fact(cashFlow), capitalExpenditures: fact(50),
      sharesOutstanding: fact(100), stockholdersEquity: fact(500),
    },
  });
  const ranked = rankDailyCandidates([
    make("LOSS", -10, 100, 20, 5, true),
    make("VOLATILE", 100, 100, 80, 5, true),
    make("DOWN", 100, 100, 20, -5, true),
    make("GOOD", 100, 100, 20, 5, true),
  ]);
  assert.deepEqual(ranked.map(({ symbol }) => symbol), ["GOOD"]);
  assert.equal(ranked[0].dailyScore >= 60, true);
});
