import test from "node:test";
import assert from "node:assert/strict";
import { choosePicks } from "../src/agent/openrouter.ts";

const symbols = ["AAA", "BBB", "CCC", "DDD", "EEE"];
const candidates = symbols.map((symbol) => ({
  symbol, close: 100, date: "2026-11-25", dip: 10, momentum: 5,
  volume: 30000, fiveYear: 20, tenYear: null,
}));
const picks = symbols.map((symbol) => ({ symbol, reason: "Historical prices show both risk and potential." }));

test("sends only market candidates to OpenRouter and validates the reply", async () => {
  const original = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return Response.json({ choices: [{ message: { content: JSON.stringify({ daily: picks, dips: [] }) } }] });
  };
  try {
    const result = await choosePicks(candidates, candidates, "fake-key", "example/free:free");
    assert.equal(result.daily.length, 5);
    assert.equal(request.url, "https://openrouter.ai/api/v1/chat/completions");
    assert.equal(request.options.headers.Authorization, "Bearer fake-key");
    const body = JSON.parse(request.options.body);
    assert.equal(body.model, "example/free:free");
    assert.deepEqual(body.response_format, { type: "json_object" });
    assert.equal(body.messages.length, 2);
    assert.doesNotMatch(request.options.body, /ALPACA_SECRET_KEY|accountId|positions/);
  } finally {
    globalThis.fetch = original;
  }
});

test("surfaces API errors and rejects unsupported symbols and malformed JSON", async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 429 });
    await assert.rejects(choosePicks(candidates, candidates, "fake-key", "example"), /HTTP 429/);
    globalThis.fetch = async () => Response.json({ choices: [{ message: { content: "not JSON" } }] });
    await assert.rejects(choosePicks(candidates, candidates, "fake-key", "example"), /invalid JSON/);
    globalThis.fetch = async () => Response.json({ choices: [{ message: { content: JSON.stringify({
      daily: [...picks.slice(0, 4), { ...picks[4], symbol: "INVALID" }], dips: [],
    }) } }] });
    await assert.rejects(choosePicks(candidates, candidates, "fake-key", "example"), /unsupported symbols/);
    await assert.rejects(choosePicks(candidates, candidates, "", "example"), /key is missing/);
  } finally {
    globalThis.fetch = original;
  }
});
