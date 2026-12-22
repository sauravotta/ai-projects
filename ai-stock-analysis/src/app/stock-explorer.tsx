"use client";

import { useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { marketHistoryQuoteSchema, tickerSchema, type MarketHistoryQuote } from "@/lib/market-history";
import styles from "./page.module.css";

const KEY = "ai-stock-analysis-market-history-v1";
const EVENT = "stock-analysis-market-history-change";
const STORAGE_ERROR = "storage-unavailable";
const watchlistSchema = z.array(marketHistoryQuoteSchema).max(25).refine(
  (quotes) => new Set(quotes.map((quote) => quote.symbol)).size === quotes.length,
  "Duplicate symbols in watchlist.",
);

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function snapshot() {
  try { return window.localStorage.getItem(KEY); } catch { return STORAGE_ERROR; }
}

function read(raw: string | null): MarketHistoryQuote[] {
  if (raw === STORAGE_ERROR) throw new Error("Browser storage is unavailable.");
  if (!raw) return [];
  try { return watchlistSchema.parse(JSON.parse(raw)); }
  catch { throw new Error("Saved watchlist data is invalid. No changes were made."); }
}

function save(quotes: MarketHistoryQuote[]) {
  window.localStorage.setItem(KEY, JSON.stringify(watchlistSchema.parse(quotes)));
  window.dispatchEvent(new Event(EVENT));
}

export default function StockExplorer() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const [symbol, setSymbol] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  let quotes: MarketHistoryQuote[];
  try { quotes = read(raw); }
  catch (error) {
    return <section className={styles.card} role="alert">{error instanceof Error ? error.message : "Watchlist error."}</section>;
  }

  async function load(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setLoading(true);
    try {
      const ticker = tickerSchema.parse(symbol.trim().toUpperCase());
      const current = read(snapshot());
      if (current.length >= 25 && !current.some((item) => item.symbol === ticker)) {
        throw new Error("The watchlist is limited to 25 symbols.");
      }
      const response = await fetch(`/api/stock?symbol=${encodeURIComponent(ticker)}`, { cache: "no-store" });
      const body: unknown = await response.json();
      if (!response.ok) {
        const detail = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
          ? body.error : "Stock data could not be loaded.";
        throw new Error(detail);
      }
      const quote = marketHistoryQuoteSchema.parse(body);
      if (quote.symbol !== ticker) throw new Error("The response did not match the requested ticker.");
      const latest = read(snapshot());
      const previous = latest.find((item) => item.symbol === ticker);
      if (previous && quote.date < previous.date) throw new Error("The provider returned an older snapshot; the saved one was retained.");
      save([...latest.filter((item) => item.symbol !== ticker), quote]);
      setSymbol("");
      setNotice(`${ticker} loaded. Verify the market date before using the data.`);
    } catch (error) {
      setNotice(error instanceof z.ZodError ? "Enter a valid US ticker." :
        error instanceof Error ? error.message : "Unable to load the stock.");
    } finally { setLoading(false); }
  }

  function remove(ticker: string) {
    try {
      save(read(snapshot()).filter((item) => item.symbol !== ticker));
      setNotice(`${ticker} removed from this watchlist.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update the watchlist.");
    }
  }

  return (
    <section className={styles.card} aria-labelledby="explorer-heading">
      <p className={styles.eyebrow}>Free historical data</p>
      <h2 id="explorer-heading">Explore US stocks and ETFs</h2>
      <p className={styles.muted}>Enter a ticker to load its latest available daily history from Market History. This is a manually refreshed watchlist, not a scan of all stocks.</p>
      <form className={styles.tradeForm} onSubmit={load}>
        <label>Ticker<input value={symbol} onChange={(event) => setSymbol(event.target.value)} placeholder="e.g. AAPL or SPY" maxLength={10} required /></label>
        <button type="submit" disabled={loading}>{loading ? "Loading…" : "Load or refresh ticker"}</button>
      </form>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {quotes.length === 0 ? <p className={styles.empty}>No symbols loaded yet.</p> : (
        <div className={styles.tableWrap}><table>
          <thead><tr><th>Symbol</th><th>Market date</th><th>Close</th><th>Daily change</th><th>Dip from sample high</th><th>Retrieved</th><th>Watchlist</th></tr></thead>
          <tbody>{quotes.map((quote) => <tr key={quote.symbol}>
            <td>{quote.symbol}</td><td>{quote.date}</td><td>${quote.close.toFixed(2)}</td>
            <td>{quote.previousClose === null ? "Unavailable" : `${((quote.close / quote.previousClose - 1) * 100).toFixed(2)}%`}</td>
            <td>{((1 - quote.close / quote.high) * 100).toFixed(2)}% ({quote.sessions} sessions)</td>
            <td>{new Date(quote.retrievedAt).toLocaleString()}</td>
            <td><button type="button" onClick={() => remove(quote.symbol)} aria-label={`Remove ${quote.symbol}`}>Remove</button></td>
          </tr>)}</tbody>
        </table></div>
      )}
      <p className={styles.muted}>The keyless sample supplies up to 100 daily bars per request. Prices are unadjusted, may be stale, and splits or dividends can distort changes. Refresh symbols individually; provider rate limits apply. This is not sufficient for 5–10 year analysis or a market-wide daily screen.</p>
    </section>
  );
}
