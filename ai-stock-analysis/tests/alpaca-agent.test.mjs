import test from "node:test";
import assert from "node:assert/strict";
import { Alpaca } from "../src/agent/alpaca.ts";

test("Alpaca requests use the paper-only host and reconcile missing orders", async () => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    if (url.includes("orders:by_client_order_id")) return new Response(null, { status: 404 });
    return Response.json({
      id: "paper-account", status: "ACTIVE", cash: "10000", equity: "10000",
      trading_blocked: false, account_blocked: false,
    });
  };
  try {
    const alpaca = new Alpaca("PK_TEST", "test-secret");
    assert.equal((await alpaca.account()).cash, 10000);
    assert.equal(await alpaca.findOrder("agent-order"), null);
    assert.ok(calls.every(({ url }) => url.startsWith("https://paper-api.alpaca.markets/")));
    assert.throws(() => new Alpaca("LIVE_TEST", "test-secret"), /paper-account/);
  } finally {
    globalThis.fetch = original;
  }
});

test("historical bars consume every page and stop explicitly on throttling", async () => {
  const original = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url) => {
    urls.push(url);
    if (urls.length === 1) return Response.json({
      bars: { AAPL: [{ t: "2026-11-24T05:00:00Z", c: 10, h: 11, v: 30000 }] },
      next_page_token: "next",
    });

    test("loads cited Alpaca news articles for only requested symbols", async () => {
      const original = globalThis.fetch;
      globalThis.fetch = async () => Response.json({
        news: [
          { id: 1, symbols: ["ABC", "OTHER"], created_at: "2026-11-25T20:00:00Z",
            headline: "Company reports annual results", summary: "Revenue and cash flow changed.",
            source: "provider", url: "https://example.com/news/1" },
        ],
        next_page_token: null,
      });
      try {
        const alpaca = new Alpaca("PK_TEST", "test-secret");
        const result = await alpaca.news(["ABC"]);
        assert.equal(result.ABC[0].headline, "Company reports annual results");
        assert.equal(result.OTHER, undefined);
      } finally {
        globalThis.fetch = original;
      }
    });
    return Response.json({
      bars: { AAPL: [{ t: "2026-11-25T05:00:00Z", c: 11, h: 12, v: 40000 }] },
      next_page_token: null,
    });
  };
  try {
    const alpaca = new Alpaca("PK_TEST", "test-secret");
    const data = await alpaca.bars(["AAPL"], "2026-11-24", "2026-11-25");
    assert.equal(data.AAPL.length, 2);
    assert.match(urls[0], /feed=iex/);
    assert.match(urls[1], /page_token=next/);
    globalThis.fetch = async () => new Response(null, { status: 429 });
    await assert.rejects(alpaca.account(), /HTTP 429/);
  } finally {
    globalThis.fetch = original;
  }
});
