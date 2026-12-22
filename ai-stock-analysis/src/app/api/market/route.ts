import { parseMarketResponse } from "@/lib/market";

export async function GET() {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Demo market data is available only in local development." }, { status: 403 });
  }

  try {
    const response = await fetch(
      "https://www.alphavantage.co/query?function=TIME_SERIES_DAILY&symbol=IBM&apikey=demo",
      { cache: "no-store", signal: AbortSignal.timeout(15000) },
    );
    if (!response.ok) throw new Error(`Market provider returned HTTP ${response.status}.`);
    const quote = parseMarketResponse(await response.json(), new Date().toISOString());
    return Response.json(quote, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Market data refresh failed:", error);
    return Response.json(
      { error: "Market data could not be refreshed. The provider may be unavailable or rate-limiting its demo." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
