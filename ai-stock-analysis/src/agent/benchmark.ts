import type { Bar } from "./strategy.ts";

export function compareBenchmark(
  history: { timestamp: number[]; equity: (number | null)[] },
  bars: Bar[], lastSession: string,
) {
  if (history.timestamp.length !== history.equity.length) {
    throw new Error("Alpaca portfolio history has mismatched timestamps and values.");
  }
  const prices = new Map(bars.map((bar) => [bar.t.slice(0, 10), bar.c]));
  const daily = history.timestamp.flatMap((timestamp, index) => {
    const date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(new Date(timestamp * 1000));
    const equity = history.equity[index];
    const price = prices.get(date);
    return date <= lastSession && equity !== null && equity > 0 && price !== undefined
      ? [{ date, equity, price }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
  const start = daily[0];
  const end = daily.at(-1);
  if (!start || !end || start.date === end.date || end.date !== lastSession) return null;
  return {
    start: start.date, end: end.date,
    portfolioReturn: (end.equity / start.equity - 1) * 100,
    spyReturn: (end.price / start.price - 1) * 100,
  };
}
