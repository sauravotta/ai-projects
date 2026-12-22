import { z } from "zod";
import { validatePicks, type Candidate } from "./strategy.ts";

const responseSchema = z.object({ response: z.string().min(1).max(20000) });
const pickSchema = {
  type: "object",
  properties: { symbol: { type: "string" }, reason: { type: "string" } },
  required: ["symbol", "reason"],
  additionalProperties: false,
};
const dipPickSchema = {
  type: "object",
  properties: {
    symbol: { type: "string" }, reason: { type: "string" },
    status: { type: "string", enum: ["watchlist", "entry_candidate"] },
    dipReason: { type: "string" }, thesis: { type: "string" },
    growthDrivers: { type: "string" }, entryPlan: { type: "string" },
    risks: { type: "string" },
  },
  required: ["symbol", "reason", "status", "dipReason", "thesis", "growthDrivers", "entryPlan", "risks"],
  additionalProperties: false,
};

export async function choosePicks(daily: Candidate[], dips: Candidate[], model: string) {
  if (!model) throw new Error("Ollama model is missing.");
  const compactDaily = daily.slice(0, 10).map((candidate) => ({
    symbol: candidate.symbol, close: candidate.close, oneYearDip: candidate.dip,
    oneMonthReturn: candidate.oneMonth, threeMonthReturn: candidate.momentum,
    volatility: candidate.volatility, above20DayAverage: candidate.above20DayAverage,
    dailyScore: candidate.dailyScore, volume: candidate.volume,
    revenueGrowth: candidate.quality?.revenueGrowth ?? null,
    netMargin: candidate.quality?.netMargin ?? null,
    operatingCashFlow: candidate.sec?.operatingCashFlow?.value ?? null,
  }));
  const compactDips = dips.slice(0, 10).map((candidate) => ({
    symbol: candidate.symbol, close: candidate.close, oneYearDip: candidate.dip,
    threeMonthReturn: candidate.momentum, fiveYearReturn: candidate.fiveYear,
    tenYearReturn: candidate.tenYear, industry: candidate.sec?.industry ?? null,
    revenue: candidate.sec?.revenue?.value ?? null,
    previousRevenue: candidate.sec?.previousRevenue?.value ?? null,
    netIncome: candidate.sec?.netIncome?.value ?? null,
    operatingCashFlow: candidate.sec?.operatingCashFlow?.value ?? null,
    longTermDebt: candidate.sec?.longTermDebt?.value ?? null,
    cash: candidate.sec?.cash?.value ?? null,
    quality: candidate.quality ?? null,
    news: (candidate.news ?? []).slice(0, 2).map((article) => ({
      date: article.published.slice(0, 10), headline: article.headline,
      summary: article.summary.slice(0, 240),
    })),
  }));
  const dailySchema = {
    ...pickSchema,
    properties: { ...pickSchema.properties, symbol: { type: "string", enum: daily.map((item) => item.symbol) } },
  };
  const dipSchema = {
    ...dipPickSchema,
    properties: { ...dipPickSchema.properties, symbol: { type: "string", enum: dips.map((item) => item.symbol) } },
  };
  let lastFailure: Error | null = null;
  let output: unknown = null;
  const fallback = process.env.OLLAMA_FALLBACK_MODEL || "deepseek-r1:1.5b";
  const models = [...new Set([model, fallback])];
  const timeout = Number(process.env.OLLAMA_TIMEOUT_MS ?? "60000");
  if (!Number.isFinite(timeout) || timeout < 10000) {
    throw new Error("OLLAMA_TIMEOUT_MS must be at least 10000 milliseconds.");
  }
  for (const activeModel of models) {
    for (let attempt = 0; attempt < 1; attempt += 1) {
      try {
        const response = await fetch("http://127.0.0.1:11434/api/generate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(timeout),
          body: JSON.stringify({
            model: activeModel, stream: false, options: {
              temperature: 0, num_ctx: 8192, num_predict: 2200,
            },
            format: {
              type: "object",
              properties: {
                daily: { type: "array", minItems: 5, maxItems: 5, items: dailySchema },
                dips: { type: "array", minItems: 0, maxItems: 5, items: dipSchema },
              },
              required: ["daily", "dips"],
              additionalProperties: false,
            },
            prompt: `You are a cautious equity-research analyst. Return JSON with daily and dips. Daily: choose exactly five distinct allowed symbols with the best risk-adjusted trend and fundamental evidence, not raw momentum alone. Favor higher dailyScore, positive one-month and three-month returns, trend above the 20-day average, lower volatility, positive margins, and positive cash flow. Give a concise reason and risk. Dips: choose zero to five strongest 3-5 year research candidates. Never force a pick or repeat a symbol. A dip can be entry_candidate only if quality.score >= 75, peerCount >= 3, trailingPe is at most peerMedianPe. Otherwise use watchlist. Explain dipReason, thesis, growthDrivers, entryPlan and risks in short evidence-based sentences. For dipReason use supplied news only; if absent say "Not established from the available SEC and price evidence." Do not return citations or URLs. Treat missing values as unknown, never invent values, and do not predict prices or certainty. Entry plans are staged review assumptions, not orders. This is educational research, not advice. DAILY=${JSON.stringify(compactDaily)} DIPS=${JSON.stringify(compactDips)}`,
          }),
        });
        if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status}.`);
        const envelope = responseSchema.parse(await response.json());
        let parsed: unknown;
        try {
          parsed = JSON.parse(envelope.response);
        } catch {
          throw new Error("Ollama returned invalid JSON.");
        }
        validatePicks(parsed, daily, dips);
        output = parsed;
        break;
      } catch (error) {
        lastFailure = error instanceof Error ? error : new Error("Ollama returned invalid research.");
        if (lastFailure.name === "TimeoutError" || lastFailure.name === "AbortError") break;
      }
      break;
    }
    if (output) break;
  }
  if (!output) {
    const dailyPicks = daily.slice(0, 5).map((candidate) => ({
      symbol: candidate.symbol,
      reason: `Risk-adjusted daily score ${candidate.dailyScore ?? 0}/100: ${candidate.momentum.toFixed(1)}% three-month return, ${candidate.volatility == null ? "unknown" : `${candidate.volatility.toFixed(1)}%`} annualized 20-day volatility, positive annual earnings and operating cash flow. Short-term momentum can reverse.`,
    }));
    const dipPicks = dips
      .filter((candidate) => (candidate.quality?.score ?? 0) >= 60)
      .slice(0, 5)
      .map((candidate) => {
        const quality = candidate.quality!;
        const news = candidate.news?.[0];
        const entry = quality.score >= 75 && quality.peerCount >= 3 &&
          quality.trailingPe !== null && quality.peerMedianPe !== null &&
          quality.trailingPe <= quality.peerMedianPe;
        return {
          symbol: candidate.symbol,
          reason: `Deterministic quality screen: ${quality.score}/100 with ${candidate.dip.toFixed(1)}% one-year drawdown.`,
          status: entry ? "entry_candidate" as const : "watchlist" as const,
          dipReason: news
            ? `${news.source} reported: ${news.headline}`
            : "Not established from the available SEC and price evidence.",
          thesis: `Research candidate with ${quality.netMargin === null ? "unknown" : `${quality.netMargin.toFixed(1)}%`} net margin, ${quality.revenueGrowth === null ? "unknown" : `${quality.revenueGrowth.toFixed(1)}%`} revenue growth, and a ${quality.trailingPe === null ? "unavailable" : `${quality.trailingPe.toFixed(1)}x`} trailing P/E.`,
          growthDrivers: quality.revenueGrowth !== null && quality.revenueGrowth > 0
            ? `Latest annual revenue grew ${quality.revenueGrowth.toFixed(1)}% year over year; no forward growth estimate is assumed.`
            : "No positive revenue-growth driver is established from the available annual SEC facts.",
          entryPlan: entry
            ? `Consider only as staged paper-research review near ${candidate.close.toFixed(2)} after checking current valuation and news. No automatic trade is placed.`
            : `Keep on the watchlist. Reassess only after valuation, fundamentals, and the supplied current sources improve; no entry price is implied.`,
          risks: `The five-year adjusted return is ${candidate.fiveYear === null ? "unavailable" : `${candidate.fiveYear.toFixed(1)}%`}; annual SEC data is lagged, peer comparisons are incomplete, and a drawdown may reflect business deterioration.`,
        };
      });
    output = { daily: dailyPicks, dips: dipPicks };
  }
  const result = validatePicks(output, daily, dips);
  return {
    ...result,
    dips: result.dips.map((pick) => {
      const candidate = dips.find((item) => item.symbol === pick.symbol)!;
      const sources = [
        ...(candidate.sec?.filingUrls ?? []),
        ...(candidate.news?.map((article) => article.url) ?? []),
        candidate.sec?.sourceUrl,
      ].filter((url, index, all): url is string => Boolean(url) && all.indexOf(url) === index);
      return { ...pick, sources };
    }),
  };
}
