import test from "node:test";
import assert from "node:assert/strict";
import { emptyState, executeTrade, getPortfolio, parseShares, stateSchema, upsertQuote } from "../src/lib/portfolio.ts";
import { parseMarketResponse } from "../src/lib/market.ts";

const now = "2026-11-25T23:00:00.000Z";
const quote = { symbol: "IBM", kind: "Stock", date: "2026-11-25", close: 10000, high: 12000, sessions: 100, retrievedAt: now };
const input = (side, shares, id) => ({ symbol: "IBM", side, shares, id, now });

test("buy and sell fractional shares using saved closing price", () => {
  const withQuote = upsertQuote(emptyState, quote);
  const bought = executeTrade(withQuote, input("buy", "1.25", "1"));
  assert.equal(getPortfolio(bought.trades).cash, 987500);
  const sold = executeTrade(bought, input("sell", "0.5", "2"));
  assert.equal(getPortfolio(sold.trades).cash, 992500);
  assert.equal(getPortfolio(sold.trades).positions.IBM, 750000);
  assert.equal(sold.trades[1].quoteDate, quote.date);
});

test("rejects overspending, short selling and invalid precision", () => {
  const state = upsertQuote(emptyState, quote);
  assert.throws(() => executeTrade(state, input("buy", "101", "1")), /Insufficient cash/);
  assert.throws(() => executeTrade(state, input("sell", "1", "1")), /Insufficient shares/);
  assert.throws(() => parseShares("0.0000001"), /decimal places/);
  assert.throws(() => parseShares("-1"), /positive/);
});

test("cash preserves fractional cents across split trades", () => {
  const state = upsertQuote(emptyState, { ...quote, close: 101, high: 120 });
  let next = executeTrade(state, input("buy", "1", "buy"));
  for (let i = 0; i < 10; i++) next = executeTrade(next, input("sell", "0.1", String(i)));
  assert.equal(getPortfolio(next.trades).cash, 1000000);
});

test("rejects corrupt history and older snapshots", () => {
  const state = upsertQuote(emptyState, quote);
  assert.throws(() => upsertQuote(state, { ...quote, date: "2026-11-24" }), /newer date/);
  assert.equal(stateSchema.safeParse({ ...state, trades: [{ id: "x", symbol: "IBM", side: "sell", shares: 1, price: 10000, quoteDate: quote.date, executedAt: now }] }).success, false);
});

test("extracts the newest real daily close and sample high, rejects provider errors", () => {
  const result = parseMarketResponse({
    "Meta Data": { "2. Symbol": "IBM", "3. Last Refreshed": "2026-11-25" },
    "Time Series (Daily)": {
      "2026-11-24": { "2. high": "110.00", "4. close": "105.00" },
      "2026-11-25": { "2. high": "108.25", "4. close": "102.50" },
    },
  }, now);
  assert.equal(result.close, 10250);
  assert.equal(result.high, 11000);
  assert.equal(result.sessions, 2);
  assert.throws(() => parseMarketResponse({ Information: "rate limited" }, now));
});
