import { parseMarketHistory, tickerSchema } from "@/lib/market-history";

export async function GET(request: Request) {
  if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Market History samples are enabled only in local development." }, { status: 403 });
  }
  const symbol = new URL(request.url).searchParams.get("symbol")?.trim().toUpperCase();
  const valid = tickerSchema.safeParse(symbol);
  if (!valid.success) return Response.json({ error: "Enter a valid US ticker." }, { status: 400 });
  try {
    const url = `https://getmarkethistory.com/api/v1/bars/stocks/us/${encodeURIComponent(valid.data)}/1d?format=json`;
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (response.status === 429) {
      return Response.json(
        { error: "Market History rate limit reached. Wait before trying again." },
        { status: 429, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!response.ok) throw new Error(`Market History returned HTTP ${response.status}.`);
    const result = parseMarketHistory(await response.json(), valid.data, new Date());
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Market History request failed:", error);
    return Response.json(
      { error: "Unable to load this symbol. Check the ticker or try again when the provider is available." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}
