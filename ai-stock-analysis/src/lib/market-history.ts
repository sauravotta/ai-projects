import { z } from "zod";

export const tickerSchema = z.string().regex(/^[A-Z][A-Z0-9.-]{0,9}$/, "Enter a valid US ticker.");

export const marketHistoryQuoteSchema = z.object({
  symbol: tickerSchema,
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  close: z.number().positive().finite(),
  high: z.number().positive().finite(),
  previousClose: z.number().positive().finite().nullable(),
  sessions: z.number().int().min(1).max(100),
  retrievedAt: z.string().datetime(),
}).refine((quote) => quote.high >= quote.close, "The historical high is below the latest close.");

export type MarketHistoryQuote = z.infer<typeof marketHistoryQuoteSchema>;

const responseSchema = z.object({
  bars: z.array(z.object({
    symbol: z.string(),
    timestamp: z.string().datetime(),
    close: z.number().positive().finite(),
    high: z.number().positive().finite(),
    is_gap: z.boolean(),
  })).max(100),
});

function marketDate(timestamp: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(timestamp));
  const part = (name: string) => parts.find((value) => value.type === name)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function parseMarketHistory(data: unknown, symbol: string, now: Date): MarketHistoryQuote {
  tickerSchema.parse(symbol);
  const response = responseSchema.parse(data);
  if (response.bars.length === 0) throw new Error(`No daily data is available for ${symbol}.`);
  const bars = response.bars.map((bar) => ({
    ...bar,
    date: marketDate(bar.timestamp),
  })).sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  if (bars.some((bar) => bar.symbol !== symbol || bar.is_gap || bar.close > bar.high) ||
      new Set(bars.map((bar) => bar.date)).size !== bars.length) {
    throw new Error("The provider returned inconsistent daily bars.");
  }
  const latest = bars[0];
  if (latest.date > marketDate(now.toISOString())) throw new Error("The provider returned a future market date.");
  return marketHistoryQuoteSchema.parse({
    symbol, date: latest.date, close: latest.close,
    high: Math.max(...bars.map((bar) => bar.high)),
    previousClose: bars[1]?.close ?? null,
    sessions: bars.length, retrievedAt: now.toISOString(),
  });
}
