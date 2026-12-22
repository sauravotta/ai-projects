# AI Stock Analysis

A **local-only prototype** for stock research and paper trading. It retrieves
real historical stock data from Market History's keyless sample and IBM and
Microsoft data from Alpha Vantage's public demo endpoints. It keeps a simulated
portfolio in the current browser.

## Run locally

Requires Node.js 22.18 or later for the test runner.

```sh
npm ci
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000), then enter a ticker under
**Explore US stocks and ETFs**. You can also select **Refresh research** and
**Refresh market data** for the separate Alpha Vantage demo. The development server binds to loopback. `npm test`,
`npm run lint`, and `npm run build` validate the app. An internet connection is
needed for the refresh; provider errors or throttling leave the previous
snapshot intact.

To build while the development server is running, use
`NEXT_DIST_DIR=.next-build npm run build` so the two processes do not share
build output.

## What works

- Load and compare up to 25 individually selected US stock or ETF tickers from
  Market History. The keyless sample returns up to 100 daily bars for a single
  ticker per request. Watchlist snapshots are stored locally; refresh each
  symbol individually and expect provider rate limits or unavailable symbols.
  The provider's latest data may be delayed. Prices are raw, so splits and
  dividends can distort changes and dip calculations.
- Retrieve the latest available daily IBM close and a high over up to 100
  returned trading sessions. See the market date and retrieval time; the
  snapshot is not a real-time quote. Raw, unadjusted prices are rounded to
  cents. Splits can distort the high and dip calculation.
- Compare IBM and Microsoft using up to 52 weeks of adjusted weekly closes and
  5- and 10-year adjusted historical returns when available. The latest weekly
  bar may be incomplete. These returns are backward-looking, not a forecast or
  fundamental analysis.
- After 4:30 p.m. Eastern, refreshing research records one candidate for the
  current market date if both symbols have current data and 52 weekly bars.
  The candidate is the larger adjusted closing-price dip, not an AI-generated
  recommendation or a buy signal. Picks remain unchanged for the day, and
  later refreshes show observed raw-price changes; splits and dividends can
  distort those changes. No scheduled refresh runs in the background.
- Start with $10,000 in virtual cash and buy or sell fractional IBM shares
  after confirming the price and date. Orders use the saved close, which may
  be stale and is not a realistic executable quote. No shorting, margin, fees,
  or slippage are modeled. Cash is calculated to fractional cents; displayed
  values are rounded.
- View cash, holdings, estimated portfolio value, gain/loss, and trade history. State is
  saved in local browser storage, is not encrypted, and is lost when that
  storage is cleared. Use one tab at a time; there is no login or multi-user
  isolation. This is not suitable for sensitive data.

## Important limitations

The separate Alpha Vantage demo supports **IBM and Microsoft research**; the
portfolio currently supports IBM only. The Market History watchlist is
user-selected, not a scan of all listed stocks. There is no AI
recommendation, automatic refresh, 5–10 year fundamental analysis, or SPY
benchmark. **Dividends and
splits are not accounted for** in the portfolio; they can make holdings and
returns incorrect. Do not rely on the estimated value after a corporate
action. This is educational research, not investment advice, and profits
are not guaranteed.

Both data endpoints are disabled in production builds. This prototype must not
be publicly deployed as a market-data service: verify the data provider's
public-display and redistribution terms first. Alpha Vantage documents its
[demo endpoint](https://www.alphavantage.co/documentation/) and
[free-tier limits](https://www.alphavantage.co/support/#api-key); its
[terms](https://www.alphavantage.co/terms_of_service/) describe personal use
as private and individual. A production version also needs authenticated
private storage, corporate-action handling, licensed data, verified AI access,
and protected scheduling.

[Market History's limits](https://getmarkethistory.com/docs/limits) describe
the free sample, and its [license](https://getmarkethistory.com/docs/terms)
permits internal research and derived works but restricts redistribution of
raw data. The local API returns only the latest close and derived summary, not
the historical bar series. Verify terms and coverage before public release.
