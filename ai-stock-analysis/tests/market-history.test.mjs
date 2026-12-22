import test from "node:test";
import assert from "node:assert/strict";
import { parseMarketHistory, tickerSchema } from "../src/lib/market-history.ts";

const now = new Date("2026-11-25T23:00:00.000Z");
const bar = (symbol, timestamp, close, high) => ({ symbol, timestamp, close, high, is_gap: false });

test("extracts newest close and sample high from unsorted US daily bars", () => {
  const quote = parseMarketHistory({ bars: [
    bar("AAPL", "2026-11-24T05:00:00Z", 120, 130),
    bar("AAPL", "2026-11-25T05:00:00Z", 125, 126),
  ] }, "AAPL", now);
  assert.equal(quote.date, "2026-11-25");
  assert.equal(quote.close, 125);
  assert.equal(quote.previousClose, 120);
  assert.equal(quote.high, 130);
  assert.equal(quote.sessions, 2);
});

test("uses New York calendar dates for a summer session", () => {
  const quote = parseMarketHistory({ bars: [
    bar("SPY", "2026-07-14T04:00:00Z", 100, 105),
  ] }, "SPY", new Date("2026-07-14T20:30:00Z"));
  assert.equal(quote.date, "2026-07-14");
  assert.equal(quote.previousClose, null);
});

test("rejects malformed, mismatched, duplicate, future and empty bars", () => {
  assert.equal(tickerSchema.safeParse("../AAPL").success, false);
  assert.throws(() => parseMarketHistory({ bars: [] }, "AAPL", now), /No daily data/);
  assert.throws(() => parseMarketHistory({ bars: [bar("MSFT", "2026-11-25T05:00:00Z", 100, 110)] }, "AAPL", now), /inconsistent/);
  assert.throws(() => parseMarketHistory({ bars: [bar("AAPL", "2026-11-25T05:00:00Z", 100, 110), bar("AAPL", "2026-11-25T05:00:00Z", 100, 110)] }, "AAPL", now), /inconsistent/);
  assert.throws(() => parseMarketHistory({ bars: [bar("AAPL", "2026-11-26T05:00:00Z", 100, 110)] }, "AAPL", now), /future/);
  assert.throws(() => parseMarketHistory({ error: "rate limited" }, "AAPL", now));
});
