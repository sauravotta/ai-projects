"use client";

import { useState, useSyncExternalStore } from "react";
import { z } from "zod";
import { candidateSchema, researchSchema, updateResearch, type Research } from "@/lib/research";
import styles from "./page.module.css";

const KEY = "ai-stock-analysis-research-v1";
const EVENT = "stock-analysis-research-change";
const ERROR = "storage-unavailable";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(EVENT, callback);
  };
}

function snapshot() {
  try { return localStorage.getItem(KEY); } catch { return ERROR; }
}

function read(raw: string | null): Research | null {
  if (raw === ERROR) throw new Error("Browser storage is unavailable.");
  if (raw === null) return null;
  try { return researchSchema.parse(JSON.parse(raw)); }
  catch { throw new Error("Saved research is invalid. No changes were made; back up or clear this site's browser storage."); }
}

function percent(value: number | null): string {
  return value === null ? "Unavailable" : `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export default function ResearchPanel() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  let research: Research | null;
  try { research = read(raw); }
  catch (error) {
    return <section className={styles.card} role="alert">{error instanceof Error ? error.message : "Research storage error."}</section>;
  }
  const pick = research?.picks.at(-1);
  const current = research?.candidates.find((item) => item.symbol === pick?.symbol);
  const returnSincePick = pick && current && current.date > pick.date
    ? (current.close / pick.close - 1) * 100 : null;

  async function refresh() {
    setLoading(true);
    setNotice("");
    try {
      const response = await fetch("/api/research", { cache: "no-store" });
      const body: unknown = await response.json();
      if (!response.ok) {
        const detail = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
          ? body.error : "Research refresh failed.";
        throw new Error(detail);
      }
      const { candidates } = z.object({ candidates: z.array(candidateSchema).length(2) }).parse(body);
      const next = updateResearch(read(snapshot()), candidates, new Date());
      localStorage.setItem(KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(EVENT));
      setNotice("Research updated. Check each market date; a new daily pick requires both current closes after 4:30 p.m. Eastern.");
    } catch (error) {
      setNotice(`${error instanceof Error ? error.message : "Research refresh failed."} Previous research remains unchanged.`);
    } finally { setLoading(false); }
  }

  return (
    <section className={styles.card} aria-labelledby="research-heading">
      <div className={styles.cardHeading}>
        <div><p className={styles.eyebrow}>Two-stock screen</p><h2 id="research-heading">Daily pick &amp; long-term context</h2></div>
        <button type="button" onClick={refresh} disabled={loading}>{loading ? "Refreshing…" : "Refresh research"}</button>
      </div>
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {research ? (
        <>
          <p className={styles.muted}>Retrieved {new Date(research.retrievedAt).toLocaleString()} from Alpha Vantage. Weekly adjusted prices; a weekly bar may be incomplete. Past returns do not predict future returns.</p>
          <div className={styles.tableWrap}><table>
            <thead><tr><th>Symbol</th><th>Market date</th><th>Close</th><th>Dip from {`≤`}52-week closing high</th><th>5-year adjusted return</th><th>10-year adjusted return</th></tr></thead>
            <tbody>{research.candidates.map((item) => <tr key={item.symbol}>
              <td>{item.symbol}</td><td>{item.date}</td><td>${item.close.toFixed(2)}</td>
              <td>{item.dip.toFixed(2)}% ({item.weeks} weeks)</td><td>{percent(item.fiveYear)}</td><td>{percent(item.tenYear)}</td>
            </tr>)}</tbody>
          </table></div>
          {pick ? <p><strong>Last recorded candidate: {pick.symbol}</strong> · {pick.date} · {pick.dip.toFixed(2)}% below its 52-week closing high. {returnSincePick === null ? "No later observed close yet." : `Observed price change since pick: ${percent(returnSincePick)} as of ${current?.date}.`}</p>
            : <p className={styles.empty}>No daily pick recorded yet. Refresh after 4:30 p.m. Eastern on a trading day with both current snapshots.</p>}
          <p className={styles.muted}>The candidate is whichever of IBM and MSFT is furthest below its adjusted weekly closing high; ties use alphabetical order. This price-only screen is not AI, fundamental analysis, or a recommendation to buy. Picks are recorded only when you refresh and aren&apos;t rewritten for the same date. Observed pick changes use raw closes, exclude dividends and splits, and can be misleading.</p>
        </>
      ) : <p className={styles.empty}>Refresh to load real IBM and Microsoft histories. No research has been recorded yet.</p>}
    </section>
  );
}
