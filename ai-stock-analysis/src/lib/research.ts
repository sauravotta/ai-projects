import { z } from "zod";

const symbol = z.enum(["IBM", "MSFT"]);
const date = z.string().refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value;
}, "Invalid market date");

export const candidateSchema = z.object({
  symbol,
  date,
  close: z.number().positive().finite(),
  dip: z.number().min(0).max(100).finite(),
  weeks: z.number().int().min(1).max(52),
  fiveYear: z.number().finite().nullable(),
  tenYear: z.number().finite().nullable(),
});

export type Candidate = z.infer<typeof candidateSchema>;

const providerResponse = z.object({
  "Meta Data": z.object({
    "2. Symbol": symbol,
    "3. Last Refreshed": date,
  }),
  "Weekly Adjusted Time Series": z.record(date, z.object({
    "4. close": z.string().regex(/^\d+(?:\.\d+)?$/),
    "5. adjusted close": z.string().regex(/^\d+(?:\.\d+)?$/),
  })),
});

export function parseWeekly(data: unknown, expected: "IBM" | "MSFT"): Candidate {
  const response = providerResponse.parse(data);
  if (response["Meta Data"]["2. Symbol"] !== expected) throw new Error("Market provider returned the wrong symbol.");
  const bars = Object.entries(response["Weekly Adjusted Time Series"])
    .map(([day, item]) => ({
      date: day,
      close: Number(item["4. close"]),
      adjusted: Number(item["5. adjusted close"]),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const latest = bars[0];
  if (!latest || latest.date !== response["Meta Data"]["3. Last Refreshed"] ||
      bars.some((bar) => !Number.isFinite(bar.adjusted) || !Number.isFinite(bar.close) || bar.adjusted <= 0 || bar.close <= 0)) {
    throw new Error("Market provider returned invalid weekly history.");
  }
  const recent = bars.slice(0, 52);
  const high = Math.max(...recent.map((bar) => bar.adjusted));
  function historicalReturn(years: number): number | null {
    const cutoff = new Date(`${latest.date}T00:00:00Z`);
    cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years);
    const prior = bars.find((bar) => bar.date <= cutoff.toISOString().slice(0, 10));
    if (!prior || cutoff.getTime() - new Date(`${prior.date}T00:00:00Z`).getTime() > 14 * 86400000) return null;
    return (latest.adjusted / prior.adjusted - 1) * 100;
  }
  return candidateSchema.parse({
    symbol: expected, date: latest.date, close: latest.close,
    dip: (1 - latest.adjusted / high) * 100, weeks: recent.length,
    fiveYear: historicalReturn(5), tenYear: historicalReturn(10),
  });
}

const pickSchema = z.object({
  date,
  symbol,
  close: z.number().positive().finite(),
  dip: z.number().min(0).max(100).finite(),
  createdAt: z.string().datetime(),
});

export const researchSchema = z.object({
  candidates: z.array(candidateSchema).length(2),
  retrievedAt: z.string().datetime(),
  picks: z.array(pickSchema).max(10_000),
});

export type Research = z.infer<typeof researchSchema>;

export function updateResearch(previous: Research | null, candidates: Candidate[], now: Date): Research {
  const validated = z.array(candidateSchema).length(2).parse(candidates);
  if (new Set(validated.map((candidate) => candidate.symbol)).size !== 2) throw new Error("Expected both research symbols.");
  if (previous && validated.some((candidate) =>
    candidate.date < (previous.candidates.find((item) => item.symbol === candidate.symbol)?.date ?? ""))) {
    throw new Error("Provider returned an older market snapshot.");
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const part = (name: string) => parts.find((item) => item.type === name)?.value;
  const today = `${part("year")}-${part("month")}-${part("day")}`;
  const time = `${part("hour")}:${part("minute")}`;
  const picks = previous?.picks ?? [];
  if (time >= "16:30" && validated.every((item) => item.date === today && item.weeks === 52) &&
      !picks.some((pick) => pick.date === today)) {
    const best = [...validated].sort((a, b) => b.dip - a.dip || a.symbol.localeCompare(b.symbol))[0];
    return researchSchema.parse({
      candidates: validated, retrievedAt: now.toISOString(),
      picks: [...picks, { date: today, symbol: best.symbol, close: best.close, dip: best.dip, createdAt: now.toISOString() }],
    });
  }
  return researchSchema.parse({ candidates: validated, retrievedAt: now.toISOString(), picks });
}
