import { z } from "zod";

export const INITIAL_CASH = 1_000_000;
const SHARE_SCALE = 1_000_000;
const MAX_PRICE = 100_000_000;
const MAX_SHARES = 1_000_000_000_000;

const symbolSchema = z.string().regex(/^[A-Z][A-Z0-9.-]{0,9}$/);
const dateSchema = z.string().refine((value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, "Enter a valid date");

export const quoteSchema = z.object({
  symbol: symbolSchema,
  kind: z.enum(["Stock", "ETF"]),
  date: dateSchema,
  close: z.number().int().min(1).max(MAX_PRICE),
  high: z.number().int().min(1).max(MAX_PRICE),
  sessions: z.number().int().min(1).max(100),
  retrievedAt: z.string().datetime(),
}).refine((quote) => quote.high >= quote.close, "High cannot be below the close");

const tradeSchema = z.object({
  id: z.string().min(1),
  symbol: symbolSchema,
  side: z.enum(["buy", "sell"]),
  shares: z.number().int().min(1).max(MAX_SHARES),
  price: z.number().int().min(1).max(MAX_PRICE),
  quoteDate: dateSchema,
  executedAt: z.string().datetime(),
});

export const stateSchema = z.object({
  version: z.literal(1),
  quotes: z.array(quoteSchema).max(50),
  trades: z.array(tradeSchema).max(10_000),
  benchmark: z.object({ price: z.number().int().min(1).max(MAX_PRICE), date: dateSchema }).nullable(),
}).superRefine((state, ctx) => {
  if (new Set(state.quotes.map((quote) => quote.symbol)).size !== state.quotes.length) {
    ctx.addIssue({ code: "custom", message: "Duplicate watchlist symbols" });
  }
  if (new Set(state.trades.map((trade) => trade.id)).size !== state.trades.length) {
    ctx.addIssue({ code: "custom", message: "Duplicate trade IDs" });
  }
  try {
    getPortfolio(state.trades);
  } catch {
    ctx.addIssue({ code: "custom", message: "Invalid trade history" });
  }
});

export type Quote = z.infer<typeof quoteSchema>;
export type Trade = z.infer<typeof tradeSchema>;
export type AppState = z.infer<typeof stateSchema>;

export const emptyState: AppState = { version: 1, quotes: [], trades: [], benchmark: null };

function parseDecimal(value: string, places: number, max: number, label: string): number {
  const pattern = new RegExp(`^(\\d+)(?:\\.(\\d{1,${places}}))?$`);
  const match = pattern.exec(value.trim());
  if (!match) throw new Error(`${label} must be a positive number with at most ${places} decimal places.`);
  const scaled = BigInt(match[1]) * BigInt(10 ** places) + BigInt((match[2] ?? "").padEnd(places, "0"));
  if (scaled < BigInt(1) || scaled > BigInt(max)) throw new Error(`${label} is outside the supported range.`);
  return Number(scaled);
}

export function parseShares(value: string): number {
  return parseDecimal(value, 6, MAX_SHARES, "Shares");
}

export function upsertQuote(state: AppState, quote: Quote): AppState {
  const previous = state.quotes.find((item) => item.symbol === quote.symbol);
  if (previous && quote.date < previous.date) throw new Error("A snapshot cannot replace a newer date.");
  if (!previous && state.quotes.length >= 50) throw new Error("The watchlist is limited to 50 symbols.");
  return { ...state, quotes: [...state.quotes.filter((item) => item.symbol !== quote.symbol), quote] };
}

export function tradeValue(price: number, shares: number): number {
  return Number((BigInt(price) * BigInt(shares) + BigInt(500_000)) / BigInt(SHARE_SCALE));
}

export function getPortfolio(trades: Trade[]) {
  let cash = BigInt(INITIAL_CASH) * BigInt(SHARE_SCALE);
  const positions: Record<string, number> = Object.create(null);
  for (const trade of trades) {
    const value = BigInt(trade.price) * BigInt(trade.shares);
    if (value < BigInt(SHARE_SCALE)) throw new Error("A trade must be worth at least one cent.");
    const held = positions[trade.symbol] ?? 0;
    if (trade.side === "buy") {
      if (value > cash || held + trade.shares > MAX_SHARES) throw new Error("Insufficient cash or share limit exceeded.");
      cash -= value;
      positions[trade.symbol] = held + trade.shares;
    } else {
      if (trade.shares > held) throw new Error("Insufficient shares.");
      cash += value;
      if (cash > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Cash exceeds the supported range.");
      positions[trade.symbol] = held - trade.shares;
    }
  }
  return { cash: Number(cash) / SHARE_SCALE, positions };
}

export function executeTrade(state: AppState, input: {
  symbol: string;
  side: "buy" | "sell";
  shares: string;
  id: string;
  now: string;
}): AppState {
  const quote = state.quotes.find((item) => item.symbol === input.symbol);
  if (!quote) throw new Error("Refresh the price snapshot for this symbol first.");
  const trade = tradeSchema.parse({
    id: input.id,
    symbol: quote.symbol,
    side: input.side,
    shares: parseShares(input.shares),
    price: quote.close,
    quoteDate: quote.date,
    executedAt: input.now,
  });
  const trades = [...state.trades, trade];
  getPortfolio(trades);
  const spy = state.quotes.find((item) => item.symbol === "SPY");
  const benchmark = state.trades.length === 0 && spy
    ? { price: spy.close, date: spy.date }
    : state.benchmark;
  return stateSchema.parse({ ...state, trades, benchmark });
}

export function dipPercent(quote: Quote): number {
  return ((quote.high - quote.close) / quote.high) * 100;
}

export function formatMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
}

export function formatShares(shares: number): string {
  return (shares / SHARE_SCALE).toFixed(6).replace(/\.?0+$/, "");
}
