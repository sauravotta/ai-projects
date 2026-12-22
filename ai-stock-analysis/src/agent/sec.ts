import { z } from "zod";

const fact = z.object({
  val: z.number().finite(), start: z.iso.date().optional(), end: z.iso.date(),
  filed: z.iso.date(), form: z.string(),
});
const companyFacts = z.object({
  entityName: z.string().optional(),
  facts: z.object({
    "us-gaap": z.record(z.string(), z.unknown()).optional(),
    dei: z.record(z.string(), z.unknown()).optional(),
  }),
});
const monetaryFacts = z.object({ units: z.object({ USD: z.array(fact).optional() }) });
const shareFacts = z.object({ units: z.object({ shares: z.array(fact).optional() }) });
const submissions = z.object({
  sic: z.string().optional(), sicDescription: z.string().optional(),
  filings: z.object({
    recent: z.object({
      accessionNumber: z.array(z.string()).optional(),
      filingDate: z.array(z.string()).optional(),
      form: z.array(z.string()).optional(),
      primaryDocument: z.array(z.string()).optional(),
    }).optional(),
  }).optional(),
});
const tickerRecords = z.record(z.string(), z.object({
  cik_str: z.number().int().positive(), ticker: z.string(),
}));

export type FilingFact = { value: number; periodEnd: string; filed: string; form: string };
export type SecResearch = {
  companyName: string | null;
  industry: string | null;
  sourceUrl: string;
  filingUrls: string[];
  revenue: FilingFact | null;
  netIncome: FilingFact | null;
  operatingCashFlow: FilingFact | null;
  previousRevenue: FilingFact | null;
  previousNetIncome: FilingFact | null;
  previousOperatingCashFlow: FilingFact | null;
  cash: FilingFact | null;
  assets: FilingFact | null;
  liabilities: FilingFact | null;
  stockholdersEquity: FilingFact | null;
  longTermDebt: FilingFact | null;
  capitalExpenditures: FilingFact | null;
  sharesOutstanding: FilingFact | null;
};

export function extractSecResearch(data: unknown, asOf: string): SecResearch | null {
  const parsed = companyFacts.parse(data);
  const facts = parsed.facts["us-gaap"];
  if (!facts) return null;
  function annual(
    tags: string[],
    factSet = facts!,
    parser: typeof monetaryFacts | typeof shareFacts = monetaryFacts,
    instant = false,
  ): { current: FilingFact | null; previous: FilingFact | null } {
    const records = tags.flatMap((tag) => {
      if (factSet[tag] === undefined) return [];
      return parser === shareFacts
        ? shareFacts.parse(factSet[tag]).units.shares ?? []
        : monetaryFacts.parse(factSet[tag]).units.USD ?? [];
    })
      .filter((entry) => {
        if (!/^(10-K|10-K\/A|20-F|20-F\/A|40-F|40-F\/A)$/.test(entry.form) ||
            entry.filed >= asOf || entry.end > asOf) return false;
        if (instant) return true;
        if (!entry.start) return false;
        const duration = (Date.parse(entry.end) - Date.parse(entry.start)) / 86400000;
        return duration >= 330 && duration <= 380;
      })
      .sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
    const current = records[0];
    if (!current || Date.parse(asOf) - Date.parse(current.filed) > 550 * 86400000) {
      return { current: null, previous: null };
    }
    const previous = records.find((entry) => {
      const gap = (Date.parse(current.end) - Date.parse(entry.end)) / 86400000;
      return gap >= 330 && gap <= 400;
    });
    const toFact = (entry: typeof current): FilingFact => ({
      value: entry.val, periodEnd: entry.end, filed: entry.filed, form: entry.form,
    });
    return { current: toFact(current), previous: previous ? toFact(previous) : null };
  }
  const revenue = annual(["RevenueFromContractWithCustomerExcludingAssessedTax", "Revenues", "SalesRevenueNet"]);
  const netIncome = annual(["NetIncomeLoss", "ProfitLoss"]);
  const cashFlow = annual(["NetCashProvidedByUsedInOperatingActivities"]);
  const cash = annual(["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"], undefined, monetaryFacts, true);
  const assets = annual(["Assets"], undefined, monetaryFacts, true);
  const liabilities = annual(["Liabilities"], undefined, monetaryFacts, true);
  const equity = annual(["StockholdersEquity"], undefined, monetaryFacts, true);
  const debt = annual(["LongTermDebtNoncurrent", "LongTermDebtAndFinanceLeaseObligationsNoncurrent"], undefined, monetaryFacts, true);
  const capex = annual(["PaymentsToAcquirePropertyPlantAndEquipment", "CapitalExpenditures"]);
  const shares = annual(["EntityCommonStockSharesOutstanding"], parsed.facts.dei ?? {}, shareFacts, true);
  const result = {
    companyName: parsed.entityName ?? null,
    industry: null,
    sourceUrl: "",
    filingUrls: [],
    revenue: revenue.current, previousRevenue: revenue.previous,
    netIncome: netIncome.current, previousNetIncome: netIncome.previous,
    operatingCashFlow: cashFlow.current, previousOperatingCashFlow: cashFlow.previous,
    cash: cash.current,
    assets: assets.current,
    liabilities: liabilities.current,
    stockholdersEquity: equity.current,
    longTermDebt: debt.current,
    capitalExpenditures: capex.current,
    sharesOutstanding: shares.current,
  };
  return result.revenue && result.netIncome ? result : null;
}

export class SecClient {
  private readonly userAgent: string;
  constructor(userAgent: string) {
    if (!userAgent || !/\S+@\S+\.\S+/.test(userAgent)) {
      throw new Error("Set SEC_USER_AGENT to an application name and contact email in .env.local.");
    }
    this.userAgent = userAgent;
  }

  private async request(url: string): Promise<unknown | null> {
    let lastError: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(url, {
          headers: { "User-Agent": this.userAgent, Accept: "application/json" },
          signal: AbortSignal.timeout(30000),
          cache: "no-store",
        });
        if (response.status === 404) return null;
        if (!response.ok) throw new Error(`SEC data returned HTTP ${response.status}.`);
        return await response.json();
      } catch (error) {
        lastError = error instanceof Error ? error : new Error("SEC request failed.");
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
      }
    }
    throw new Error(`SEC request failed for ${url}: ${lastError?.message ?? "unknown error"}.`);
  }

  async research(symbols: string[], asOf: string): Promise<Map<string, SecResearch>> {
    const records = tickerRecords.parse(await this.request("https://www.sec.gov/files/company_tickers.json"));
    const lookup = new Map(Object.values(records).map((entry) => [entry.ticker.toUpperCase(), entry.cik_str]));
    const result = new Map<string, SecResearch>();
    for (const symbol of symbols) {
      const cik = lookup.get(symbol) ?? lookup.get(symbol.replaceAll(".", "-"));
      if (!cik) continue;
      const data = await this.request(`https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, "0")}.json`);
      if (data !== null) {
        const research = extractSecResearch(data, asOf);
        if (research) {
          const sourceUrl = `https://data.sec.gov/api/xbrl/companyfacts/CIK${String(cik).padStart(10, "0")}.json`;
          const profile = submissions.parse(await this.request(
            `https://data.sec.gov/submissions/CIK${String(cik).padStart(10, "0")}.json`,
          ));
          const recent = profile.filings?.recent;
          const filingUrls = (recent?.form ?? []).flatMap((form, index) => {
            if (!["10-K", "10-K/A", "10-Q", "8-K"].includes(form)) return [];
            const accession = recent?.accessionNumber?.[index]?.replaceAll("-", "");
            const document = recent?.primaryDocument?.[index];
            return accession && document
              ? [`https://www.sec.gov/Archives/edgar/data/${cik}/${accession}/${document}`] : [];
          }).slice(0, 6);
          result.set(symbol, {
            ...research, industry: profile.sicDescription ?? null, sourceUrl, filingUrls,
          });
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return result;
  }
}
