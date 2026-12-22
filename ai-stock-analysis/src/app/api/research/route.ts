import { parseWeekly } from "@/lib/research";

export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Demo market data is available only in local development." }, { status: 403 });
  }
  try {
    const candidates = [];
    for (const symbol of ["IBM", "MSFT"] as const) {
      if (candidates.length) await new Promise((resolve) => setTimeout(resolve, 750));
      const response = await fetch(
        `https://www.alphavantage.co/query?function=TIME_SERIES_WEEKLY_ADJUSTED&symbol=${symbol}&apikey=demo`,
        { cache: "no-store", signal: AbortSignal.timeout(15000) },
      );
      if (!response.ok) throw new Error(`Market provider returned HTTP ${response.status}.`);
      candidates.push(parseWeekly(await response.json(), symbol));
    }
    return Response.json({ candidates }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Research refresh failed:", error);
    return Response.json(
      { error: "Research refresh failed; the provider may be unavailable or rate-limiting its demo." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
