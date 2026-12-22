import { z } from "zod";
import type { SecResearch } from "./sec.ts";
import type { NewsArticle } from "./alpaca.ts";

export const barSchema = z.object({
  t: z.string().datetime({ offset: true }),
  c: z.number().positive().finite(),
  h: z.number().positive().finite(),
  v: z.number().nonnegative().finite(),
});
export type Bar = z.infer<typeof barSchema>;

export type Candidate = {
  symbol: string;
  close: number;
  date: string;
  dip: number;
  momentum: number;
  oneMonth: number | null;
  volatility: number | null;
  above20DayAverage: boolean | null;
  dailyScore: number | null;
  volume: number;
  fiveYear: number | null;
  tenYear: number | null;
  sec?: SecResearch;
  news?: NewsArticle[];
  quality?: QualityMetrics;
};

export type QualityMetrics = {
  score: number;
  marketCap: number | null;
  trailingPe: number | null;
  revenueGrowth: number | null;
  netMargin: number | null;
  freeCashFlow: number | null;
  fcfYield: number | null;
  debtToEquity: number | null;
  currentRatio: number | null;
  peerMedianPe: number | null;
  peerMedianMargin: number | null;
  peerCount: number;
};

export function scoreBars(symbol: string, input: Bar[], marketDate: string): Candidate | null {
  const bars = [...input].sort((a, b) => a.t.localeCompare(b.t));
  if (bars.length < 150 || bars.at(-1)?.t.slice(0, 10) !== marketDate) return null;
  const latest = bars.at(-1)!;
  const recent = bars.slice(-20);
  const volume = recent.reduce((sum, bar) => sum + bar.v, 0) / recent.length;
  if (latest.c < 5 || volume < 25000) return null;
  const high = Math.max(...bars.map((bar) => bar.h));
  const prior = bars.at(-64);
  if (!prior || high < latest.c) return null;
  const monthAgo = bars.at(-22);
  const returns = bars.slice(-21).slice(1).map((bar, index) =>
    bar.c / bars.slice(-21)[index].c - 1);
  const averageReturn = returns.reduce((sum, value) => sum + value, 0) / Math.max(returns.length, 1);
  const variance = returns.reduce((sum, value) => sum + (value - averageReturn) ** 2, 0) /
    Math.max(returns.length - 1, 1);
  const average20Day = recent.reduce((sum, bar) => sum + bar.c, 0) / recent.length;
  return {
    symbol, close: latest.c, date: marketDate,
    dip: (1 - latest.c / high) * 100,
    momentum: (latest.c / prior.c - 1) * 100,
    oneMonth: monthAgo ? (latest.c / monthAgo.c - 1) * 100 : null,
    volatility: Math.sqrt(variance) * Math.sqrt(252) * 100,
    above20DayAverage: latest.c > average20Day,
    dailyScore: null,
    volume, fiveYear: null, tenYear: null,
  };
}

export function addLongHistory(candidate: Candidate, input: Bar[]): Candidate {
  const bars = [...input].sort((a, b) => a.t.localeCompare(b.t));
  const latest = bars.at(-1);
  if (!latest || latest.t.slice(0, 10) !== candidate.date) {
    throw new Error(`Long-term history is stale for ${candidate.symbol}.`);
  }
  function performance(years: number): number | null {
    const target = new Date(`${candidate.date}T00:00:00Z`);
    target.setUTCFullYear(target.getUTCFullYear() - years);
    const old = bars.findLast((bar) => bar.t.slice(0, 10) <= target.toISOString().slice(0, 10));
    if (!old || target.getTime() - Date.parse(old.t) > 10 * 86400000) return null;
    return (latest!.c / old.c - 1) * 100;
  }
  return { ...candidate, fiveYear: performance(5), tenYear: performance(10) };
}

function median(values: number[]): number | null {
  const sorted = values.sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function ratio(numerator: number | null, denominator: number | null): number | null {
  return numerator !== null && denominator !== null && denominator !== 0 ? numerator / denominator : null;
}

export function addQualityMetrics(candidate: Candidate): Candidate {
  const facts = candidate.sec;
  if (!facts) return candidate;
  const marketCap = facts.sharesOutstanding ? candidate.close * facts.sharesOutstanding.value : null;
  const revenueGrowth = facts.revenue && facts.previousRevenue && facts.previousRevenue.value !== 0
    ? (facts.revenue.value / facts.previousRevenue.value - 1) * 100 : null;
  const netMargin = facts.netIncome && facts.revenue
    ? ratio(facts.netIncome.value * 100, facts.revenue.value) : null;
  const freeCashFlow = facts.operatingCashFlow
    ? facts.operatingCashFlow.value - Math.abs(facts.capitalExpenditures?.value ?? 0)
    : null;
  const trailingPe = marketCap !== null && facts.netIncome && facts.netIncome.value > 0
    ? marketCap / facts.netIncome.value : null;
  const fcfYield = ratio(freeCashFlow !== null && freeCashFlow > 0 ? freeCashFlow * 100 : null, marketCap);
  const debtToEquity = ratio(facts.longTermDebt?.value ?? null, facts.stockholdersEquity && facts.stockholdersEquity.value > 0
    ? facts.stockholdersEquity.value : null);
  const cashToDebt = ratio(facts.cash?.value ?? null, facts.longTermDebt && facts.longTermDebt.value > 0
    ? facts.longTermDebt.value : null);
  let score = 0;
  if (facts.netIncome && facts.netIncome.value > 0) score += 25;
  if (freeCashFlow !== null && freeCashFlow > 0) score += 25;
  if (revenueGrowth !== null && revenueGrowth > 0) score += 15;
  if (netMargin !== null && netMargin >= 10) score += 10;
  if (cashToDebt !== null && cashToDebt >= 0.5) score += 15;
  else if (facts.longTermDebt === null) score += 8;
  if (candidate.dip >= 15 && candidate.dip <= 60) score += 10;
  return {
    ...candidate,
    quality: {
      score, marketCap, trailingPe, revenueGrowth, netMargin, freeCashFlow, fcfYield,
      debtToEquity, currentRatio: null, peerMedianPe: null, peerMedianMargin: null,
      peerCount: 0,
    },
  };
}

export function rankLongTermDips(candidates: Candidate[]): Candidate[] {
  const enriched = candidates.map(addQualityMetrics);
  const sectors = new Map<string, Candidate[]>();
  for (const candidate of enriched) {
    const sector = candidate.sec?.industry;
    if (sector) sectors.set(sector, [...(sectors.get(sector) ?? []), candidate]);
  }

  for (const peers of sectors.values()) {
    const pe = median(peers.flatMap((candidate) =>
      candidate.quality?.trailingPe !== null && candidate.quality?.trailingPe !== undefined
        ? [candidate.quality.trailingPe] : []));
    const margin = median(peers.flatMap((candidate) =>
      candidate.quality?.netMargin !== null && candidate.quality?.netMargin !== undefined
        ? [candidate.quality.netMargin] : []));
    for (const candidate of peers) {
      if (!candidate.quality) continue;
      candidate.quality.peerMedianPe = pe;
      candidate.quality.peerMedianMargin = margin;
      candidate.quality.peerCount = peers.length;
      if (peers.length >= 3 && candidate.quality.trailingPe !== null && pe !== null &&
          candidate.quality.trailingPe <= pe) {
        candidate.quality.score += 10;
      }
      candidate.quality.score = Math.min(100, candidate.quality.score);
    }
  }
  return enriched.sort((a, b) =>
    (b.quality?.score ?? 0) - (a.quality?.score ?? 0) ||
    (a.quality?.trailingPe ?? Number.POSITIVE_INFINITY) - (b.quality?.trailingPe ?? Number.POSITIVE_INFINITY) ||
    b.dip - a.dip);
}

export function rankDailyCandidates(candidates: Candidate[]): Candidate[] {
  return candidates.map((candidate) => {
    const enriched = addQualityMetrics(candidate);
    const quality = enriched.quality;
    let score = 0;
    if (candidate.momentum > 0) score += 20;
    if (candidate.oneMonth !== null && candidate.oneMonth > 0) score += 15;
    if (candidate.above20DayAverage) score += 15;
    if (candidate.volatility !== null && candidate.volatility <= 35) score += 15;
    else if (candidate.volatility !== null && candidate.volatility <= 60) score += 8;
    if (candidate.volume >= 100000) score += 5;
    if (quality && quality.netMargin !== null && quality.netMargin > 0) score += 10;
    if (quality && quality.revenueGrowth !== null && quality.revenueGrowth > 0) score += 10;
    if (quality && quality.fcfYield !== null && quality.fcfYield > 0) score += 10;
    return { ...enriched, dailyScore: Math.min(100, score) };
  }).filter((candidate) =>
    candidate.dailyScore !== null && candidate.dailyScore >= 60 &&
    candidate.oneMonth !== null && candidate.oneMonth > 0 &&
    candidate.momentum > 0 && candidate.above20DayAverage === true &&
    candidate.volatility !== null && candidate.volatility <= 60 &&
    candidate.quality?.netMargin !== null && candidate.quality?.netMargin !== undefined &&
    candidate.quality.netMargin > 0 &&
    candidate.sec?.operatingCashFlow?.value !== undefined &&
    candidate.sec.operatingCashFlow.value > 0)
    .sort((a, b) => (b.dailyScore ?? 0) - (a.dailyScore ?? 0) ||
      (a.volatility ?? Number.POSITIVE_INFINITY) - (b.volatility ?? Number.POSITIVE_INFINITY));
}

const pickSchema = z.object({
  symbol: z.string().min(1).max(16),
  reason: z.string().min(10).max(400),
  status: z.enum(["watchlist", "entry_candidate"]).optional(),
  dipReason: z.string().max(800).optional(),
  thesis: z.string().max(800).optional(),
  growthDrivers: z.string().max(800).optional(),
  entryPlan: z.string().max(800).optional(),
  risks: z.string().max(800).optional(),
  sources: z.array(z.string().url()).max(10).optional(),
});
const modelSchema = z.object({
  daily: z.array(pickSchema).length(5),
  dips: z.array(pickSchema).min(0).max(5),
});
export type Picks = z.infer<typeof modelSchema>;

export function validatePicks(data: unknown, daily: Candidate[], dips: Candidate[]): Picks {
  const result = modelSchema.parse(data);
  for (const [picks, candidates] of [[result.daily, daily], [result.dips, dips]] as const) {
    const allowed = new Set(candidates.map((candidate) => candidate.symbol));
    if (new Set(picks.map((pick) => pick.symbol)).size !== picks.length ||
        picks.some((pick) => !allowed.has(pick.symbol))) {
      throw new Error("AI returned duplicate or unsupported symbols.");
    }
  }
  for (const dip of result.dips) {
    if (!dip.status || !dip.dipReason || !dip.thesis || !dip.growthDrivers || !dip.entryPlan ||
        !dip.risks) {
      throw new Error("AI returned an incomplete long-term research candidate.");
    }
    const candidate = dips.find((item) => item.symbol === dip.symbol);
    if (!candidate) throw new Error("AI returned an unsupported long-term candidate.");
    const allowedUrls = new Set([
      ...(candidate.sec?.filingUrls ?? []),
      ...(candidate.news?.map((article) => article.url) ?? []),
      candidate.sec?.sourceUrl,
    ].filter((url): url is string => Boolean(url)));
    if (dip.sources?.some((url) => !allowedUrls.has(url))) {
      throw new Error("AI returned an unsupported research source.");
    }
    if (dip.status === "entry_candidate" &&
        (!candidate.quality || candidate.quality.score < 75 ||
         candidate.quality.trailingPe === null || candidate.quality.peerMedianPe === null ||
         candidate.quality.peerCount < 3 ||
         candidate.quality.trailingPe > candidate.quality.peerMedianPe)) {
      throw new Error("AI labeled a candidate as an entry point without meeting the evidence rules.");
    }
  }
  return result;
}

export function lastClosedSession(
  calendar: { date: string; close: string }[], easternDate: string, easternTime: string,
): string | null {
  const minutes = (time: string) => {
    const [hour, minute] = time.split(":").map(Number);
    return hour * 60 + minute;
  };
  return calendar.filter((day) => day.date < easternDate ||
    (day.date === easternDate && minutes(easternTime) >= minutes(day.close) + 30))
    .map((day) => day.date).sort().at(-1) ?? null;
}

export function isTradingPlanReady(planDate: string, easternDate: string, isOpen: boolean): boolean {
  return isOpen && easternDate > planDate;
}
