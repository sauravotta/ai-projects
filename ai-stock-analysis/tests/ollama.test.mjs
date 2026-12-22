import test from "node:test";
import assert from "node:assert/strict";
import { choosePicks } from "../src/agent/ollama.ts";

const symbols = ["AAA", "BBB", "CCC", "DDD", "EEE"];
const candidates = symbols.map((symbol) => ({
  symbol, close: 100, date: "2026-11-25", dip: 10, momentum: 5,
  volume: 30000, fiveYear: 20, tenYear: null,
}));
const picks = symbols.map((symbol) => ({ symbol, reason: "Historical prices show both risk and potential." }));

test("sends candidates to local Ollama and validates its response", async () => {
  const original = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return Response.json({ response: JSON.stringify({ daily: picks, dips: [] }) });
  };
  try {
    const result = await choosePicks(candidates, candidates, "llama3.2:latest");
    assert.equal(result.daily.length, 5);
    assert.equal(request.url, "http://127.0.0.1:11434/api/generate");
    const body = JSON.parse(request.options.body);
    assert.equal(body.model, "llama3.2:latest");
    assert.equal(body.format.properties.daily.minItems, 5);
    assert.match(body.prompt, /3-5 year research candidates/);
    assert.match(body.prompt, /Never force a pick/);
    assert.doesNotMatch(request.options.body, /ALPACA_SECRET_KEY|accountId|positions/);
  } finally {
    globalThis.fetch = original;
  }
});

test("recovers deterministically from Ollama errors and invalid picks", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 404 });
    const unavailable = await choosePicks(candidates, [], "missing-model");
    assert.equal(unavailable.daily.length, 5);
    assert.equal(unavailable.dips.length, 0);
    globalThis.fetch = async () => Response.json({ response: "not JSON" });
    const malformed = await choosePicks(candidates, [], "test-model");
    assert.equal(malformed.daily.length, 5);
    globalThis.fetch = async () => Response.json({ response: JSON.stringify({
      daily: [...picks.slice(0, 4), { ...picks[4], symbol: "INVALID" }], dips: [],
    }) });
    const unsupported = await choosePicks(candidates, [], "test-model");
    assert.equal(unsupported.daily.length, 5);
  } finally {
    globalThis.fetch = original;
  }
});

test("publishes deterministic sourced research when Ollama times out", async () => {
  const original = globalThis.fetch;
  const previousTimeout = process.env.OLLAMA_TIMEOUT_MS;
  process.env.OLLAMA_TIMEOUT_MS = "10000";
  globalThis.fetch = async () => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };
  const enriched = [{
    ...candidates[0],
    news: [],
    sec: {
      sourceUrl: "https://example.com/sec", filingUrls: [],
      industry: "Software", revenue: { value: 100 }, previousRevenue: { value: 90 },
    },
    quality: {
      score: 70, trailingPe: 30, peerMedianPe: 25, peerCount: 5,
      revenueGrowth: 11.1, netMargin: 20, freeCashFlow: 20, fcfYield: 2,
    },
  }];
  try {
    const result = await choosePicks(candidates, enriched, "slow-model");
    assert.equal(result.daily.length, 5);
    assert.equal(result.dips.length, 1);
    assert.equal(result.dips[0].status, "watchlist");
    assert.match(result.dips[0].reason, /Deterministic quality screen/);
    assert.deepEqual(result.dips[0].sources, ["https://example.com/sec"]);
  } finally {
    globalThis.fetch = original;
    if (previousTimeout === undefined) delete process.env.OLLAMA_TIMEOUT_MS;
    else process.env.OLLAMA_TIMEOUT_MS = previousTimeout;
  }
});
