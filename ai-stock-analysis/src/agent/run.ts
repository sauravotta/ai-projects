import { mkdir, open, unlink, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { Alpaca } from "./alpaca.ts";
import { choosePicks } from "./ollama.ts";
import { SecClient } from "./sec.ts";
import { compareBenchmark } from "./benchmark.ts";
import { addLongHistory, isTradingPlanReady, lastClosedSession, rankDailyCandidates, rankLongTermDips, scoreBars, type Candidate } from "./strategy.ts";
import { readState, writeState, type State } from "./store.ts";
import { isNewPaperAccount } from "../lib/paper-account.ts";

const agent = new Alpaca(process.env.ALPACA_KEY_ID ?? "", process.env.ALPACA_SECRET_KEY ?? "");
const dir = join(process.cwd(), ".agent-data");
const lockPath = join(dir, "agent.lock");

function eastern(timestamp: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(timestamp));
  const part = (name: string) => parts.find((item) => item.type === name)?.value;
  return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
}

function yearsBefore(date: string, years: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCFullYear(result.getUTCFullYear() - years);
  return result.toISOString().slice(0, 10);
}

async function research(session: string, state: State): Promise<State> {
  const model = process.env.OLLAMA_MODEL || "llama3.2:latest";
  const sec = new SecClient(process.env.SEC_USER_AGENT ?? "");
  const symbols = await agent.assets();
  if (symbols.length < 5) throw new Error("Alpaca returned too few eligible assets.");
  state = { ...state, status: `Screening ${symbols.length} eligible assets on IEX.`, universe: symbols.length, error: null };
  await writeState(state);
  const series = await agent.bars(symbols, yearsBefore(session, 1), session);
  const candidates = symbols.map((symbol) => scoreBars(symbol, series[symbol] ?? [], session))
    .filter((candidate): candidate is Candidate => candidate !== null);
  if (candidates.length < 10) throw new Error("Too few liquid assets have sufficient current IEX data.");
  const dailyShortlist = [...candidates].sort((a, b) => b.momentum - a.momentum).slice(0, 60);
  const broadDipShortlist = [...candidates]
    .filter((candidate) => candidate.dip >= 10)
    .sort((a, b) => b.volume - a.volume || b.dip - a.dip)
    .slice(0, 200);
  const longHistory = await agent.bars(broadDipShortlist.map((item) => item.symbol), yearsBefore(session, 10), session);
  const longTerm = broadDipShortlist.map((item) => addLongHistory(item, longHistory[item.symbol] ?? []))
    .filter((item) => item.fiveYear !== null);
  state = { ...state, status: "Loading SEC filings for shortlisted candidates.", screened: candidates.length };
  await writeState(state);
  const filings = await sec.research([...new Set([...dailyShortlist, ...longTerm].map((item) => item.symbol))], session);
  function withFilings(items: Candidate[]): Candidate[] {
    return items.flatMap((item) => {
      const filing = filings.get(item.symbol);
      return filing ? [{ ...item, sec: filing }] : [];
    });
  }
  const daily = rankDailyCandidates(withFilings(dailyShortlist)).slice(0, 15);
  const longTermRanked = rankLongTermDips(withFilings(longTerm));
  const dips = longTermRanked
    .filter((candidate) => (candidate.quality?.score ?? 0) >= 60)
    .slice(0, 15);
  if (daily.length < 5) {
    throw new Error("Fewer than five daily candidates have the required IEX history and SEC fundamentals.");
  }
  if (dips.length) {
    const articles = await agent.news(dips.map((candidate) => candidate.symbol));
    for (const candidate of dips) {
      candidate.news = (articles[candidate.symbol] ?? [])
        .filter((article) => eastern(article.published).date <= session);
    }
  }
  state = { ...state, status: "AI is evaluating the screened candidates.", screened: candidates.length };
  await writeState(state);
  const picks = await choosePicks(daily, dips, model);
  return {
    ...state, session, daily: picks.daily, dips: picks.dips, dipMethod: "evidence-v3",
    candidates: [...dips, ...daily.filter((item) => !dips.some((entry) => entry.symbol === item.symbol))],
    orders: [], tradeDate: null, status: "Research ready; the agent will trade when the next market session opens.", error: null,
  };
}

async function cycle() {
  let state = await readState();
  const [account, positions, clock] = await Promise.all([agent.account(), agent.positions(), agent.clock()]);
  const now = eastern(clock.timestamp);
  if (account.status !== "ACTIVE" || account.trading_blocked || account.account_blocked) {
    throw new Error("Alpaca paper account is not available for trading.");
  }
  let tradingError: string | null = null;
  if (!state.accountId) {
    if (!isNewPaperAccount(account.cash, account.equity, positions.length)) {
      tradingError = "Paper trading paused: use a dedicated, empty $100,000 paper account.";
    } else if ((await agent.orders()).length) {
      tradingError = "Paper trading paused: use a paper account without prior orders.";
    } else {
      state = { ...state, accountId: account.id, trackingStart: now.date };
      await writeState(state);
    }
  } else if (state.accountId !== account.id) {
    tradingError = "Paper trading paused: paper account changed.";
  }
  state = { ...state, portfolio: tradingError ? null : { cash: account.cash, equity: account.equity, positions },
    error: tradingError, updatedAt: new Date().toISOString() };
  await writeState(state);
  const start = new Date(`${now.date}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 14);
  const calendar = await agent.calendar(start.toISOString().slice(0, 10), now.date);
  const session = lastClosedSession(calendar, now.date, now.time);
  if (!session) throw new Error("No recent closed market session was found.");
  if (!tradingError) {
    const trackingStart = state.trackingStart ?? now.date;
    if (!state.trackingStart) {
      state = { ...state, trackingStart };
      await writeState(state);
    }
    const orderHistory = await agent.orders();
    let benchmark: State["benchmark"] = null;
    if (trackingStart <= session) {
      const portfolioHistory = await agent.portfolioHistory(trackingStart);
      const spy = await agent.bars(["SPY"], trackingStart, session);
      benchmark = compareBenchmark(portfolioHistory, spy.SPY ?? [], session);
    }
    state = {
      ...state,
      history: orderHistory.filter((order) => (order.filled_qty ?? 0) > 0).map((order) => ({
        id: order.id, symbol: order.symbol, side: order.side, status: order.status,
        filled_qty: order.filled_qty!, filled_avg_price: order.filled_avg_price ?? null,
        filled_at: order.filled_at ?? null,
      })),
      benchmark,
    };
    await writeState(state);
  } else {
    state = { ...state, history: [], benchmark: null };
    await writeState(state);
  }
  if (state.session !== session || state.dipMethod !== "evidence-v3") {
    state = await research(session, state);
    state.updatedAt = new Date().toISOString();
    await writeState(state);
  }
  if (tradingError) {
    await writeState({ ...state, status: "Research ready; paper trading is paused.", error: tradingError, updatedAt: new Date().toISOString() });
    return;
  }
  const tradingClock = await agent.clock();
  const tradingNow = eastern(tradingClock.timestamp);
  if (!isTradingPlanReady(session, tradingNow.date, tradingClock.is_open) || tradingNow.date !== now.date) return;
  if (state.tradeDate !== tradingNow.date) {
    const existing = await agent.openOrders();
    if (existing.length) {
      throw new Error("Open paper orders exist. Waiting for them to settle before planning.");
    }
    const targets = new Set(state.daily.map((pick) => pick.symbol));
    const orders: State["orders"] = positions.filter((position) => !targets.has(position.symbol)).map((position) => ({
      symbol: position.symbol, side: "sell", qty: String(position.qty),
      client_order_id: `stockagent-${tradingNow.date}-sell-${position.symbol}`,
    }));
    const held = new Set(positions.map((position) => position.symbol));
    const buys = state.daily.filter((pick) => !held.has(pick.symbol));
    const amount = Math.floor(Math.min(account.equity * 0.1, account.cash * 0.8 / Math.max(buys.length, 1)) * 100) / 100;
    if (amount >= 1) for (const pick of buys) {
      orders.push({ symbol: pick.symbol, side: "buy", notional: amount.toFixed(2),
        client_order_id: `stockagent-${tradingNow.date}-buy-${pick.symbol}` });
    }
    state = { ...state, orders, tradeDate: tradingNow.date, status: "Paper order plan saved.", error: null };
    await writeState(state);
  }
  for (const order of state.orders) {
    const existing = await agent.findOrder(order.client_order_id);
    if (existing) {
      if (["rejected", "canceled", "expired"].includes(existing.status)) {
        throw new Error(`Paper order for ${order.symbol} is ${existing.status}; no replacement submitted.`);
      }
      continue;
    }
    await agent.submit(order);
  }
  await writeState({ ...state, status: "Daily paper orders submitted or already present.", error: null, updatedAt: new Date().toISOString() });
}

await mkdir(dir, { recursive: true, mode: 0o700 });
let lock: FileHandle;
try {
  lock = await open(lockPath, "wx", 0o600);
} catch (error) {
  if (error instanceof Error && "code" in error && error.code === "EEXIST") {
    throw new Error("Another agent is running, or a stale .agent-data/agent.lock remains after a crash.");
  }
  throw error;
}
await lock.writeFile(String(process.pid));
async function cleanup() {
  await lock.close();
  await unlink(lockPath);
}
process.once("SIGINT", () => { void cleanup().finally(() => process.exit(0)); });
process.once("SIGTERM", () => { void cleanup().finally(() => process.exit(0)); });
const watch = process.env.AGENT_LOOP === "true";
console.log(watch
  ? "Paper-only agent started. Checking every 15 minutes."
  : "Paper-only agent started. Running one on-demand cycle.");
do {
  try {
    await cycle();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected agent failure.";
    console.error("Agent cycle failed:", message);
    const state = await readState();
    await writeState({ ...state, error: message, status: "Agent paused; it will retry.", updatedAt: new Date().toISOString() });
    if (!watch) process.exitCode = 1;
  }
  if (watch) await new Promise((resolve) => setTimeout(resolve, 15 * 60 * 1000));
} while (watch);
await cleanup();
