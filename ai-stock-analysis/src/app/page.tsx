"use client";

import { useCallback, useEffect, useState } from "react";
import type { State } from "@/agent/store";
import { INITIAL_PAPER_BALANCE } from "@/lib/paper-account";
import styles from "./page.module.css";

type Dashboard = Omit<State, "accountId">;
const money = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });
const percent = (value: number | null) => value === null ? "Unavailable" : `${value.toFixed(1)}%`;
const multiple = (value: number | null) => value === null ? "Unavailable" : `${value.toFixed(1)}x`;

export default function Home() {
  const [data, setData] = useState<Dashboard | null>(null);
  const [password, setPassword] = useState("");
  const [loginRequired, setLoginRequired] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/agent", { cache: "no-store" });
      if (response.status === 401) { setLoginRequired(true); setData(null); return; }
      if (!response.ok) throw new Error("Unable to load saved agent state.");
      const result: Dashboard = await response.json();
      setData(result);
      setLoginRequired(false);
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load saved agent state.");
    }
  }, []);

  useEffect(() => {
    const initial = setTimeout(() => { void refresh(); }, 0);
    const timer = setInterval(refresh, 30000);
    return () => { clearTimeout(initial); clearInterval(timer); };
  }, [refresh]);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch("/api/agent/session", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const result: { error?: string } = await response.json();
      setPassword("");
      if (!response.ok) throw new Error(result.error ?? "Login failed.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Login failed.");
    }
  }

  function picks(title: string, items: Dashboard["daily"], kind: string) {
    return <section className={styles.card}>
      <p className={styles.eyebrow}>{kind}</p><h2>{title}</h2>
      {kind === "3–5 year research" && <>
        <p className={styles.muted}>Evidence-based research across liquid U.S. equities with at least a 10% one-year decline. Candidates require five years of price history, recent SEC statements and a quality score of at least 60. The list may contain zero to five candidates when evidence is weak.</p>
        {items.length > 0 && data?.dipMethod !== "evidence-v3" &&
          <p className={styles.muted}>These saved candidates use the previous method. Restart the agent to regenerate them with the current evidence model.</p>}
      </>}
      {kind === "Daily execution" && <p className={styles.muted}>
        This is the only list eligible for automatic paper trading. Candidates must have a positive margin and operating cash flow, positive 1-month and 3-month trends, acceptable volatility, and a daily evidence score of at least 60/100. It is a short-term momentum strategy, not a guarantee or long-term valuation recommendation.
      </p>}
      {!items.length ? <p className={styles.empty}>Waiting for the agent to complete research.</p> :
        <ol>{items.map((item) => {
          const metrics = data?.candidates.find((candidate) => candidate.symbol === item.symbol);
          return <li key={item.symbol}>
            <strong>{item.symbol}</strong>{metrics && <span className={styles.muted}> · IEX close {money(metrics.close)} · 1y dip {metrics.dip.toFixed(1)}% · 3m change {metrics.momentum.toFixed(1)}%
              {metrics.fiveYear !== null && ` · 5y adjusted return ${metrics.fiveYear.toFixed(1)}%`}
              {metrics.tenYear !== null && ` · 10y adjusted return ${metrics.tenYear.toFixed(1)}%`}</span>}
            <p className={styles.muted}>{item.reason}</p>
            {kind === "Daily execution" && metrics?.dailyScore !== null && metrics?.dailyScore !== undefined &&
              <div className={styles.metricGrid}>
                <div><span>Daily score</span><strong>{metrics.dailyScore}/100</strong></div>
                <div><span>1-month return</span><strong>{percent(metrics.oneMonth ?? null)}</strong></div>
                <div><span>3-month return</span><strong>{percent(metrics.momentum)}</strong></div>
                <div><span>20-day volatility</span><strong>{percent(metrics.volatility ?? null)}</strong></div>
                <div><span>Above 20-day average</span><strong>{metrics.above20DayAverage ? "Yes" : "No"}</strong></div>
                <div><span>Net margin</span><strong>{percent(metrics.quality?.netMargin ?? null)}</strong></div>
              </div>}
            {kind === "3–5 year research" && item.status && <p>
              <span className={item.status === "entry_candidate" ? styles.entryBadge : styles.watchBadge}>
                {item.status === "entry_candidate" ? "Potential entry" : "Watchlist"}
              </span>
            </p>}
            {kind === "3–5 year research" && metrics?.quality && <div className={styles.metricGrid}>
              <div><span>Quality score</span><strong>{metrics.quality.score}/100</strong></div>
              <div><span>Trailing P/E</span><strong>{multiple(metrics.quality.trailingPe)}</strong></div>
              <div><span>Peer median P/E</span><strong>{multiple(metrics.quality.peerMedianPe)}</strong></div>
              <div><span>SEC-industry peers</span><strong>{metrics.quality.peerCount ?? 0}</strong></div>
              <div><span>Revenue growth</span><strong>{percent(metrics.quality.revenueGrowth)}</strong></div>
              <div><span>Net margin</span><strong>{percent(metrics.quality.netMargin)}</strong></div>
              <div><span>FCF yield</span><strong>{percent(metrics.quality.fcfYield)}</strong></div>
              <div><span>Debt / equity</span><strong>{multiple(metrics.quality.debtToEquity)}</strong></div>
            </div>}
            {kind === "3–5 year research" && item.thesis && <>
              <dl className={styles.research}>
                <dt>Why it is on the list</dt><dd>{item.thesis}</dd>
                <dt>Evidence for the dip</dt><dd>{item.dipReason}</dd>
                <dt>Growth drivers supported by evidence</dt><dd>{item.growthDrivers}</dd>
                <dt>Staged approach</dt><dd>{item.entryPlan}</dd>
                <dt>Major risks</dt><dd>{item.risks}</dd>
              </dl>
            </>}
            {metrics?.sec && <p className={styles.muted}>
              SEC annual facts: {(["revenue", "netIncome", "operatingCashFlow"] as const).map((key) => {
                const fact = metrics.sec?.[key];
                const label = { revenue: "revenue", netIncome: "net income", operatingCashFlow: "operating cash flow" }[key];
                return fact ? `${label} ${money(fact.value)} (${fact.form}, filed ${fact.filed}, period ended ${fact.periodEnd})` : `${label} unavailable`;
              }).join(" · ")}
            </p>}
            {kind === "3–5 year research" && metrics?.sec && <p className={styles.muted}>
              Previous annual facts: {(["previousRevenue", "previousNetIncome", "previousOperatingCashFlow"] as const).map((key) => {
                const fact = metrics.sec?.[key];
                const label = { previousRevenue: "revenue", previousNetIncome: "net income", previousOperatingCashFlow: "operating cash flow" }[key];
                return fact ? `${label} ${money(fact.value)} (period ended ${fact.periodEnd}, filed ${fact.filed})` : `${label} unavailable`;
              }).join(" · ")}
            </p>}
            {kind === "3–5 year research" && metrics?.news?.length ? <div className={styles.sources}>
              <strong>Current evidence and sources</strong>
              <ul>{metrics.news.map((article) =>
                <li key={article.id}><a href={article.url} target="_blank" rel="noreferrer">{article.headline}</a> · {article.source} · {new Date(article.published).toLocaleDateString()}</li>)}
                {item.sources?.map((url) => <li key={url}><a href={url} target="_blank" rel="noreferrer">Primary SEC filing or company-facts source</a></li>)}
              </ul>
            </div> : null}
          </li>;
        })}</ol>}
    </section>;
  }

  return <div className={styles.page}>
    <header className={styles.header}><div className={styles.brand}><span className={styles.brandMark} aria-hidden="true">↗</span>AI Stock Analysis</div><span className={styles.badge}>Local · paper only</span></header>
    <main className={styles.main}>
      <section className={styles.hero}><p className={styles.eyebrow}>Autonomous research &amp; paper trading</p>
        <h1>Research the market.<br /><span>Let the agent practice.</span></h1>
        <p>AI-selected research and a virtual portfolio. No real-money trades.</p>
      </section>
      <div className={styles.alert}><strong>Educational experiment, not investment advice.</strong>
        Alpaca&apos;s free IEX feed represents one exchange, not the complete U.S. market. Long-term research uses historical prices, selected annual SEC facts, and current supplied news headlines—not a complete financial analysis. Forward estimates and broad valuation history are unavailable; a dip is not proof of value. AI explanations can be inaccurate. Paper trading omits dividends and other real-world costs. Returns are not guaranteed.</div>
      {error && <p className={styles.alert} role="alert">{error}</p>}
      {loginRequired ? <section className={styles.card}>
        <p className={styles.eyebrow}>Private dashboard</p><h2>Sign in</h2>
        <p className={styles.muted}>Enter the dashboard password configured locally in .env.local. Never enter your Alpaca secret here.</p>
        <form className={styles.tradeForm} onSubmit={login}>
          <label>Dashboard password<input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /></label>
          <button type="submit">Unlock</button>
        </form>
      </section> : data && <>
        {data.error && <p className={styles.alert} role="alert">{data.error}</p>}
        <section className={styles.card}>
          <p className={styles.eyebrow}>Agent status</p><h2>{data.status}</h2>
          <p className={styles.muted}>Last update: {data.updatedAt !== new Date(0).toISOString() ? new Date(data.updatedAt).toLocaleString() : "not yet"} · Research session: {data.session ?? "not yet"}
            {" "}· Eligible universe: {data.universe} · Screened with sufficient IEX data: {data.screened}</p>
          <p className={styles.muted}>The default agent runs on demand: run <code>npm run agent</code> once, then it exits. For continuous 15-minute checks, use <code>npm run agent:watch</code>. Setup instructions are in ALPACA_SETUP.md.</p>
        </section>
        <div className={styles.grid}>
          {picks("Top five daily picks", data.daily, "Daily execution")}
          {picks("Top five long-term dips", data.dips, "3–5 year research")}
        </div>
        <section className={styles.card}>
          <p className={styles.eyebrow}>Alpaca paper account</p><h2>Portfolio</h2>
          {data.portfolio ? <>
            <div className={styles.stats}>
              <div><span>Equity</span><strong>{money(data.portfolio.equity)}</strong></div>
              <div><span>Cash</span><strong>{money(data.portfolio.cash)}</strong></div>
              <div><span>Change from {money(INITIAL_PAPER_BALANCE)}</span><strong>{money(data.portfolio.equity - INITIAL_PAPER_BALANCE)}</strong></div>
            </div>
            <div className={styles.tableWrap}><table><thead><tr><th>Symbol</th><th>Shares</th><th>Market value</th></tr></thead>
              <tbody>{data.portfolio.positions.map((position) => <tr key={position.symbol}><td>{position.symbol}</td><td>{position.qty}</td><td>{money(position.market_value)}</td></tr>)}</tbody></table></div>
            {!data.portfolio.positions.length && <p className={styles.empty}>No open positions.</p>}
          </> : <p className={styles.empty}>Waiting for the paper account connection.</p>}
          <p className={styles.muted}>Values are the last agent snapshot, not live updates. Alpaca&apos;s paper account does not simulate dividends.</p>
        </section>
        <section className={styles.card}>
          <p className={styles.eyebrow}>Performance</p><h2>Portfolio vs. SPY</h2>
          {data.benchmark ? <p>From {data.benchmark.start} to {data.benchmark.end}: portfolio {data.benchmark.portfolioReturn.toFixed(2)}% · SPY {data.benchmark.spyReturn.toFixed(2)}%</p> :
            <p className={styles.empty}>Waiting for at least two matching completed trading sessions with portfolio and SPY data.</p>}
          <p className={styles.muted}>Both returns use matching daily closes after tracking began. SPY uses adjusted IEX prices; paper-account equity excludes simulated dividends. This is not a total-return comparison.</p>
        </section>
        <section className={styles.card}>
          <p className={styles.eyebrow}>Actual executions</p><h2>Recent paper fills</h2>
          {data.history?.length ? <div className={styles.tableWrap}><table><thead><tr><th>Filled at</th><th>Side</th><th>Symbol</th><th>Shares filled</th><th>Average price</th><th>Status</th></tr></thead>
            <tbody>{data.history.map((fill) => <tr key={fill.id}><td>{fill.filled_at ? new Date(fill.filled_at).toLocaleString() : "Unavailable"}</td><td>{fill.side.toUpperCase()}</td><td>{fill.symbol}</td><td>{fill.filled_qty}</td><td>{fill.filled_avg_price !== null ? money(fill.filled_avg_price) : "Unavailable"}</td><td>{fill.status}</td></tr>)}</tbody></table></div> :
            <p className={styles.empty}>No fills recorded in the latest account snapshot.</p>}
          <p className={styles.muted}>Based on the latest 500 Alpaca orders; partially filled orders appear with their cumulative filled quantity.</p>
        </section>
        <section className={styles.card}><p className={styles.eyebrow}>Automatic execution</p><h2>Latest paper order plan</h2>
          <p className={styles.muted}>Trade date: {data.tradeDate ?? "not yet"}. Orders target only the daily evidence-ranked list after a completed market close and only on a later open trading session. Long-term candidates are not traded automatically. On holidays or after an early close, the next eligible session may be the following trading day. Orders use Alpaca&apos;s paper simulator and may not fill.</p>
          {!data.orders.length ? <p className={styles.empty}>No orders planned yet.</p> :
            <ul>{data.orders.map((order) => <li key={order.client_order_id}>{order.side.toUpperCase()} {order.symbol}: {order.notional ? money(Number(order.notional)) : `${order.qty} shares`}</li>)}</ul>}
        </section>
      </>}
    </main>
    <footer className={styles.footer}>Educational paper trading only. Past returns do not predict future results.</footer>
  </div>;
}
