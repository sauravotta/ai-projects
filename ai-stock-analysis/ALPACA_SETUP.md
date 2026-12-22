# Alpaca agent groundwork

The local dashboard requires a password and has passed basic local login checks.
The autonomous agent has connected to an Alpaca paper account but still needs
end-to-end trading verification.

The screenshot shared in chat exposed a key and secret. Revoke that key in
Alpaca and create a replacement. Never put credentials in chat or commit them.
For local development, create an ignored `.env.local` file in this directory
using the variable names in `.env.example`. Set `DASHBOARD_PASSWORD` to a
password of at least 6 characters, separate from both Alpaca credentials.
Short passwords are easier to guess; use a long random password when possible.
Never use a real-money API key.

```text
ALPACA_KEY_ID=your_new_paper_key
ALPACA_SECRET_KEY=your_new_paper_secret
DASHBOARD_PASSWORD=your_dashboard_password
OLLAMA_MODEL=llama3.2:latest
SEC_USER_AGENT=YourAppName your-contact@example.com
```

The dashboard works only in the local development server at
`http://127.0.0.1:3000` or `http://localhost:3000`; production access is
disabled. The agent code is restricted to Alpaca's paper endpoint and uses
the local Ollama service for research (`OLLAMA_MODEL` defaults to
`llama3.2:latest`). The local Ollama service and model must be running and
available. It requires a
dedicated, empty $100,000 paper account to trade; research can run while trading
is paused for an account that does not meet that requirement. The account
currently configured has a $100,000 starting balance, not $10,000. The agent
does not simulate a separate $10,000 sleeve or reset the Alpaca account. To use
$10,000 instead, a dedicated paper account with that actual starting balance and
corresponding guard and baseline changes are needed.

Set `SEC_USER_AGENT` to your own application name and contact email, as required
by SEC fair-access rules. The agent requires annual revenue and net income
filings no more than 550 days old for each shortlisted candidate; filings from
the research date itself are excluded because their time of publication is
not known. Absent data is not invented. It saves its
status and order plan in the ignored `.agent-data` directory. The free IEX feed
represents one exchange. Research uses price history and selected annual SEC
facts, not news or a comprehensive financial analysis, and AI explanations
can be wrong. For the 3–5-year dip research list, the agent screens liquid IEX equities with
at least a 10% decline, evaluates a dynamic top-200 price/liquidity pool for
five years of history, and adds point-in-time SEC annual facts. Its quality
score considers profitability, free cash flow, revenue growth, margins, cash
versus long-term debt, drawdown magnitude, and trailing P/E versus the SEC
industry peer median when enough peer data exists. Current news headlines from
Alpaca are supplied as evidence; the model may only cite supplied source URLs.
Ollama returns zero to five candidates and must leave the list empty rather
than manufacture an opportunity. The dashboard distinguishes watchlist
candidates from potential entry points, which require a score of at least 75,
at least three SEC-industry peers, and trailing P/E no higher than the available
peer median. The SEC data is
annual and IEX is a single exchange; forward P/E, analyst estimates,
comprehensive competitive analysis, valuation history, and paywalled research
are unavailable. The list is not a forecast, personalized advice, or a
guarantee that a stock will recover. Long-term candidates are never
automatically traded. The portfolio comparison starts at the first matching portfolio
and SPY closing observations after tracking begins, and ends at the latest
completed session; it is unavailable if matching data is missing. SPY adjusted
prices and paper-account returns differ in dividend treatment. Alpaca paper
trading does not simulate dividends. Do not use the output as investment advice.

Run the local dashboard with `npm run dev`, then run the agent on demand with
`npm run agent`. It performs one cycle and exits, so each refresh or trade check
requires an explicit invocation. Use `npm run agent:watch` only if continuous
15-minute checks are wanted. This on-demand default means the agent cannot
automatically execute a future trading session unless it is run during that
eligible session. It uses a local JSON file, which is not
durable serverless storage. Its order history displays fills from the latest 500
orders, not necessarily every historical execution.
Daily execution candidates now use a separate evidence score. The first 60
momentum candidates are checked against SEC facts; only companies with positive
annual net margin and operating cash flow, positive one- and three-month trends,
price above the 20-day average, and annualized volatility at or below 60% can
reach the final list. The score also considers liquidity, growth, FCF yield and
volatility. Lower-quality or loss-making momentum stocks are excluded even if
their price return is large.

After updating the agent, restart it to use new logic. Saved picks continue to
use their original method until the next completed research session.

Before enabling it, authenticated integration tests, dashboard security
validation, and deployment and scheduling safeguards still need to be
completed. Vercel deployment and public market-data redistribution are not
configured.
