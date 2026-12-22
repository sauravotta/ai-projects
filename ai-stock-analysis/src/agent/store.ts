import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const filingFact = z.object({ value: z.number().finite(), periodEnd: z.string(), filed: z.string(), form: z.string() });
const newsArticle = z.object({
  id: z.number().int(), symbol: z.string(), published: z.string(), headline: z.string(),
  summary: z.string(), source: z.string(), url: z.string().url(),
});
const quality = z.object({
  score: z.number(), marketCap: z.number().nullable(), trailingPe: z.number().nullable(),
  revenueGrowth: z.number().nullable(), netMargin: z.number().nullable(),
  freeCashFlow: z.number().nullable(), fcfYield: z.number().nullable(),
  debtToEquity: z.number().nullable(), currentRatio: z.number().nullable(),
  peerMedianPe: z.number().nullable(), peerMedianMargin: z.number().nullable(),
  peerCount: z.number().nonnegative().optional(),
});
const candidate = z.object({
  symbol: z.string(), close: z.number(), date: z.string(), dip: z.number(),
  momentum: z.number(), volume: z.number(), fiveYear: z.number().nullable(), tenYear: z.number().nullable(),
  oneMonth: z.number().nullable().optional(),
  volatility: z.number().nullable().optional(),
  above20DayAverage: z.boolean().nullable().optional(),
  dailyScore: z.number().nullable().optional(),
  sec: z.object({
    companyName: z.string().nullable().optional(), industry: z.string().nullable().optional(),
    sourceUrl: z.string().optional(), filingUrls: z.array(z.string().url()).optional(),
    revenue: filingFact.nullable(), netIncome: filingFact.nullable(), operatingCashFlow: filingFact.nullable(),
    previousRevenue: filingFact.nullable().optional(), previousNetIncome: filingFact.nullable().optional(),
    previousOperatingCashFlow: filingFact.nullable().optional(),
    cash: filingFact.nullable().optional(), assets: filingFact.nullable().optional(),
    liabilities: filingFact.nullable().optional(), stockholdersEquity: filingFact.nullable().optional(),
    longTermDebt: filingFact.nullable().optional(), capitalExpenditures: filingFact.nullable().optional(),
    sharesOutstanding: filingFact.nullable().optional(),
  }).optional(),
  news: z.array(newsArticle).optional(),
  quality: quality.optional(),
});
const pick = z.object({
  symbol: z.string(), reason: z.string(),
  status: z.enum(["watchlist", "entry_candidate"]).optional(),
  dipReason: z.string().optional(), thesis: z.string().optional(),
  growthDrivers: z.string().optional(), entryPlan: z.string().optional(),
  risks: z.string().optional(), sources: z.array(z.string().url()).optional(),
});
export const stateSchema = z.object({
  accountId: z.string().optional(),
  trackingStart: z.string().optional(),
  updatedAt: z.string(),
  status: z.string(),
  error: z.string().nullable(),
  universe: z.number(),
  screened: z.number(),
  session: z.string().nullable(),
  dipMethod: z.string().optional(),
  daily: z.array(pick),
  dips: z.array(pick),
  candidates: z.array(candidate),
  portfolio: z.object({ cash: z.number(), equity: z.number(), positions: z.array(z.object({
    symbol: z.string(), qty: z.number(), market_value: z.number(),
  })) }).nullable(),
  orders: z.array(z.object({
    symbol: z.string(), side: z.enum(["buy", "sell"]), client_order_id: z.string(),
    notional: z.string().optional(), qty: z.string().optional(),
  })),
  tradeDate: z.string().nullable(),
  history: z.array(z.object({
    id: z.string(), symbol: z.string(), side: z.enum(["buy", "sell"]), status: z.string(),
    filled_qty: z.number(), filled_avg_price: z.number().nullable(), filled_at: z.string().nullable(),
  })).optional(),
  benchmark: z.object({
    start: z.string(), end: z.string(), portfolioReturn: z.number(), spyReturn: z.number(),
  }).nullable().optional(),
});
export type State = z.infer<typeof stateSchema>;

const directory = join(process.cwd(), ".agent-data");
const path = join(directory, "state.json");
export const initialState: State = {
  updatedAt: new Date(0).toISOString(), status: "Agent has not run yet.", error: null,
  universe: 0, screened: 0, session: null, daily: [], dips: [], candidates: [],
  portfolio: null, orders: [], tradeDate: null,
};

export async function readState(): Promise<State> {
  try {
    return stateSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return initialState;
    throw error;
  }
}

export async function writeState(state: State): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(stateSchema.parse(state)), { mode: 0o600 });
  await rename(tmp, path);
}
