import test from "node:test";
import assert from "node:assert/strict";
import { compareBenchmark } from "../src/agent/benchmark.ts";

test("compares only matching closed portfolio and SPY sessions", () => {
  const timestamp = ["2026-11-23T21:00:00Z", "2026-11-24T21:00:00Z", "2026-11-25T21:00:00Z"]
    .map((date) => Date.parse(date) / 1000);
  const history = { timestamp, equity: [100000, 102000, 105000] };
  const bars = [
    { t: "2026-11-23T05:00:00Z", c: 100 },
    { t: "2026-11-24T05:00:00Z", c: 103 },
    { t: "2026-11-25T05:00:00Z", c: 110 },
  ];
  const result = compareBenchmark(history, bars, "2026-11-24");
  assert.equal(result.start, "2026-11-23");
  assert.equal(result.end, "2026-11-24");
  assert.ok(Math.abs(result.portfolioReturn - 2) < 0.001);
  assert.ok(Math.abs(result.spyReturn - 3) < 0.001);
  assert.equal(compareBenchmark(history, bars.slice(0, 1), "2026-11-24"), null);
  assert.equal(compareBenchmark(history, bars, "2026-11-26"), null);
  assert.throws(() => compareBenchmark({ timestamp, equity: [1] }, bars, "2026-11-24"), /mismatched/);
});
