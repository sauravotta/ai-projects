import { z } from "zod";
import type { Quote } from "./portfolio";

const providerResponse = z.object({
  "Meta Data": z.object({
    "2. Symbol": z.literal("IBM"),
    "3. Last Refreshed": z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  "Time Series (Daily)": z.record(
    z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    z.object({
      "2. high": z.string().regex(/^\d+(\.\d+)?$/),
      "4. close": z.string().regex(/^\d+(\.\d+)?$/),
    }),
  ),
});

export function parseMarketResponse(data: unknown, retrievedAt: string): Quote {
  const parsed = providerResponse.parse(data);
  const bars = Object.entries(parsed["Time Series (Daily)"])
    .sort(([a], [b]) => b.localeCompare(a))
    .slice(0, 100);
  const latest = bars[0];
  if (!latest || latest[0] !== parsed["Meta Data"]["3. Last Refreshed"]) {
    throw new Error("Market data has no matching latest daily bar.");
  }
  const close = Math.round(Number(latest[1]["4. close"]) * 100);
  const highs = bars.map(([, bar]) => Number(bar["2. high"]));
  const high = Math.round(Math.max(...highs) * 100);
  if (!Number.isSafeInteger(close) || !Number.isSafeInteger(high) || close < 1 || high < close || high > 100_000_000) {
    throw new Error("Market data contains invalid prices.");
  }
  return {
    symbol: "IBM",
    kind: "Stock",
    date: latest[0],
    close,
    high,
    sessions: bars.length,
    retrievedAt,
  };
}
