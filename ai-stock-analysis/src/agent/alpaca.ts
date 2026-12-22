import { z } from "zod";
import { barSchema, type Bar } from "./strategy.ts";

const assetsSchema = z.array(z.object({
  symbol: z.string(),
  status: z.string(),
  tradable: z.boolean(),
  fractionable: z.boolean(),
  class: z.string(),
}));
const barsSchema = z.object({
  bars: z.record(z.string(), z.array(barSchema)).nullable(),
  next_page_token: z.string().nullable(),
});
const amount = z.string().regex(/^\d+(?:\.\d+)?$/).transform(Number);
export const accountSchema = z.object({
  id: z.string(), status: z.string(), cash: amount, equity: amount,
  trading_blocked: z.boolean(), account_blocked: z.boolean(),
});
export const positionSchema = z.object({
  symbol: z.string(), qty: amount, market_value: amount,
});
export const orderSchema = z.object({
  id: z.string(), client_order_id: z.string(), symbol: z.string(),
  side: z.enum(["buy", "sell"]), status: z.string(),
  filled_qty: amount.optional(), filled_avg_price: amount.nullable().optional(),
  filled_at: z.string().datetime({ offset: true }).nullable().optional(),
});
export type NewsArticle = {
  id: number; symbol: string; published: string; headline: string;
  summary: string; source: string; url: string;
};
const newsSchema = z.object({
  news: z.array(z.object({
    id: z.number().int(), symbols: z.array(z.string()), created_at: z.string().datetime({ offset: true }),
    headline: z.string().min(1), summary: z.string(), source: z.string(), url: z.string().url(),
  })),
  next_page_token: z.string().nullable(),
});

export class Alpaca {
  private lastRequest = 0;
  private key: string;
  private secret: string;
  constructor(key: string, secret: string) {
    if (!key || !secret) throw new Error("Set ALPACA_KEY_ID and ALPACA_SECRET_KEY in .env.local.");
    if (!key.startsWith("PK")) throw new Error("A paper-account API key is required.");
    this.key = key;
    this.secret = secret;
  }

  private async request(host: "trading" | "data", path: string, init?: RequestInit, allowNotFound = false): Promise<unknown> {
    const wait = Math.max(0, 400 - (Date.now() - this.lastRequest));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    this.lastRequest = Date.now();
    const base = host === "trading" ? "https://paper-api.alpaca.markets" : "https://data.alpaca.markets";
    const attempts = !init?.method || init.method === "GET" ? 3 : 1;
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const response = await fetch(`${base}${path}`, {
          ...init,
          headers: {
            "APCA-API-KEY-ID": this.key, "APCA-API-SECRET-KEY": this.secret,
            "Content-Type": "application/json",
          },
          signal: AbortSignal.timeout(30000),
          cache: "no-store",
        });
        if (response.status === 404 && allowNotFound) return null;
        if (!response.ok) throw new Error(`Alpaca ${path.split("?")[0]} returned HTTP ${response.status}.`);
        return await response.json();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error("Alpaca request failed.");
        if (attempt < attempts - 1) {
          await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
        }
      }
    }
    throw lastError ?? new Error(`Alpaca ${path.split("?")[0]} request failed.`);
  }

  async account() { return accountSchema.parse(await this.request("trading", "/v2/account")); }
  async positions() { return z.array(positionSchema).parse(await this.request("trading", "/v2/positions")); }
  async orders() {
    return z.array(orderSchema).parse(await this.request("trading", "/v2/orders?status=all&limit=500&direction=desc"));
  }
  async portfolioHistory(start: string) {
    const query = new URLSearchParams({ start: `${start}T12:00:00Z`, timeframe: "1D" });
    return z.object({
      timestamp: z.array(z.number().int()),
      equity: z.array(z.number().finite().nonnegative().nullable()),
    }).parse(await this.request("trading", `/v2/account/portfolio/history?${query}`));
  }
  async openOrders() {
    return z.array(orderSchema).parse(await this.request("trading", "/v2/orders?status=open&limit=500"));
  }
  async findOrder(clientOrderId: string) {
    const query = new URLSearchParams({ client_order_id: clientOrderId });
    const result = await this.request("trading", `/v2/orders:by_client_order_id?${query}`, undefined, true);
    return result === null ? null : orderSchema.parse(result);
  }
  async clock() {
    return z.object({ timestamp: z.string().datetime({ offset: true }), is_open: z.boolean() })
      .parse(await this.request("trading", "/v2/clock"));
  }
  async calendar(start: string, end: string) {
    return z.array(z.object({ date: z.string(), close: z.string() }))
      .parse(await this.request("trading", `/v2/calendar?start=${start}&end=${end}`));
  }
  async assets() {
    const data = assetsSchema.parse(await this.request("trading", "/v2/assets?status=active&asset_class=us_equity"));
    return data.filter((asset) => asset.status === "active" && asset.class === "us_equity" &&
      asset.tradable && asset.fractionable && /^[A-Z][A-Z.]{0,9}$/.test(asset.symbol))
      .map((asset) => asset.symbol);
  }
  async bars(symbols: string[], start: string, end: string): Promise<Record<string, Bar[]>> {
    const result: Record<string, Bar[]> = {};
    for (let i = 0; i < symbols.length; i += 100) {
      const batch = symbols.slice(i, i + 100);
      let token: string | null = null;
      const seen = new Set<string>();
      do {
        const query = new URLSearchParams({
          symbols: batch.join(","), timeframe: "1Day", start, end: `${end}T23:59:59Z`,
          feed: "iex", adjustment: "all", limit: "10000",
        });
        if (token) query.set("page_token", token);
        const data = barsSchema.parse(await this.request("data", `/v2/stocks/bars?${query}`));
        for (const [symbol, bars] of Object.entries(data.bars ?? {})) {
          if (!batch.includes(symbol)) throw new Error("Alpaca returned an unexpected symbol.");
          (result[symbol] ??= []).push(...bars);
        }
        token = data.next_page_token;
        if (token) {
          if (seen.has(token)) throw new Error("Alpaca repeated a historical-data page token.");
          seen.add(token);
        }
      } while (token);
    }
    return result;
  }
  async news(symbols: string[]): Promise<Record<string, NewsArticle[]>> {
    const result: Record<string, NewsArticle[]> = {};
    for (let i = 0; i < symbols.length; i += 50) {
      const batch = symbols.slice(i, i + 50);
      const query = new URLSearchParams({
        symbols: batch.join(","), limit: "50", sort: "desc", exclude_contentless: "true",
      });
      const data = newsSchema.parse(await this.request("data", `/v1beta1/news?${query}`));
      for (const article of data.news) {
        for (const symbol of article.symbols) {
          if (!batch.includes(symbol)) continue;
          const items = result[symbol] ??= [];
          if (items.length < 2) items.push({
            id: article.id, symbol, published: article.created_at, headline: article.headline,
            summary: article.summary, source: article.source, url: article.url,
          });
        }
      }
    }
    return result;
  }
  async submit(order: { symbol: string; side: "buy" | "sell"; client_order_id: string; notional?: string; qty?: string }) {
    return orderSchema.parse(await this.request("trading", "/v2/orders", {
      method: "POST",
      body: JSON.stringify({ ...order, type: "market", time_in_force: "day" }),
    }));
  }
}
